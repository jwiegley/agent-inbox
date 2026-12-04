// The review of the answers not sent (S9.5; the design, 7.5), as the sheet
// keeps it: the answers that wait for John's tap, whether the sheet's
// buttons wait, and what the last Send came to. These are the answers that
// go only on his tap, each ten minutes old or older, and an entry shows no
// more than its asker's title and `Answer {key}, given {HH:MM} offline`: a
// Send or a Discard that landed on the wrong one would be hard to see
// afterwards. So nothing moves under his finger with a live button on it
// (the screens' review, U15):
//
// - the whole sheet waits, every entry's Send and Discard, from a press
//   until SETTLE_MS after the list was drawn anew. A Discard needs no
//   network, so the list is drawn again milliseconds after the tap, and a
//   neighbour takes the place of the answer acted on: the one above it where
//   the sheet stands at the foot of the window, the one below it elsewhere;
// - the outbox is read before anything is let go, and the new list comes in
//   the one change that takes the answer out, still waiting: the answer
//   acted on is never drawn with live buttons;
// - the sheet opens waiting, and settles after its first list, since it
//   comes up under the finger that asked for it;
// - a press while the sheet waits starts nothing.
//
// A Send or a Discard that is rejected, or a reading that is, says so in the
// sheet's one line, and the list is read all the same. And a sheet that has
// gone draws nothing more and closes nothing: its close is the screen's
// `shut`, which would close whatever was opened since.
//
// The clock is the browser's timers, handed in. Nothing here is drawn.
import type { AnswerFlow, FlowResult } from "../item/answerFlow";
import * as L from "../lines";
import { Cell } from "../observe";
import { SETTLE_MS } from "../settle";
import type { OutboxEntry } from "../store/outbox";

// What the sheet draws: the answers that wait, newest first (J94); whether every
// entry's Send and Discard wait; and what the last Send came to, where that
// is not hera's taking it, or null for nothing to say.
export interface ReviewState { entries: readonly OutboxEntry[]; waiting: boolean; line: string | null }

// What the review asks for: the flow of the pairing in force, the browser's
// timers, and the sheet's close, asked once nothing is left to review. The
// close is told whether it is `late`: the last act was a Send, which waited
// for hera's answer, and so the sheet goes by her word, some time after his
// press, and not in the turn of it as after a Discard, which asks nothing
// of the network. What the sheet uncovers then came under his finger by no
// press of his at that moment (stream/stillness.ts, `cameUnasked`).
export interface ReviewDeps {
  flow: Pick<AnswerFlow, "review" | "sendReviewed" | "discardReviewed">;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (id: unknown) => void;
  onEmpty: (late: boolean) => void;
}

// The line of what a Send came to: none where hera took the answer.
function outcome(result: FlowResult): string | null {
  return result.type === "held" ? null : result.type === "queued" ? L.queued : result.line;
}

export class Review {
  // It waits from the first: the sheet has just come up.
  readonly state = new Cell<ReviewState>({ entries: [], waiting: true, line: null });
  readonly #deps: ReviewDeps;
  // An act, or the first listing, is under way: until its settle is set, no other begins.
  #acting = false;
  // The settle's timer while it runs.
  #timer: { id: unknown } | null = null;
  // The sheet went.
  #gone = false;

  constructor(deps: ReviewDeps) {
    this.#deps = deps;
  }

  // The sheet opened: it lists what the outbox holds for review, and
  // settles. An outbox with nothing to review closes nothing here: the sheet
  // was asked for.
  open(): Promise<void> {
    return this.#during(null, null);
  }

  // John's Send on the answer `id`: it goes as an outbox answer goes, and
  // what that came to, where it is not hera's taking it, is the sheet's line.
  send(id: string): Promise<void> {
    return this.#during(async () => outcome(await this.#deps.flow.sendReviewed(id)), "late");
  }

  // John's Discard on the answer `id`: it leaves the outbox unsent, and the line stays as it stands.
  discard(id: string): Promise<void> {
    return this.#during(async () => {
      await this.#deps.flow.discardReviewed(id);
      return this.state.get().line;
    }, "atOnce");
  }

  // The sheet went: nothing more is drawn, no timer is left, and nothing is closed.
  gone(): void {
    this.#gone = true;
    this.#clear();
  }

  // One act, or with none the first listing. The sheet waits from before
  // anything is asked of the flow; the outbox is read once the act is over,
  // whatever it came to; the list read, the line and the wait are set in one
  // change; and the wait ends SETTLE_MS after it. It never rejects. With
  // `closes`, an act of his, the sheet is closed where nothing is left, and
  // the close is told whether hera was waited for (`late`).
  async #during(act: (() => Promise<string | null>) | null, closes: "late" | "atOnce" | null): Promise<void> {
    if (this.#gone || this.#acting || (act !== null && this.state.get().waiting)) return;
    this.#acting = true;
    this.#clear();
    if (!this.state.get().waiting) this.state.set({ ...this.state.get(), waiting: true });
    let { entries, line } = this.state.get();
    try {
      if (act !== null) line = await act();
    } catch {
      line = L.storeCouldNotBeRead;
    }
    try {
      // The outbox keeps and sends its answers oldest first; the sheet lists them newest first (J94).
      entries = [...await this.#deps.flow.review()].reverse();
    } catch {
      line = L.storeCouldNotBeRead;
    }
    this.#acting = false;
    if (this.#gone) return;
    this.state.set({ entries, waiting: true, line });
    this.#timer = { id: this.#deps.setTimeout(() => {
      this.#timer = null;
      this.state.set({ ...this.state.get(), waiting: false });
    }, SETTLE_MS) };
    if (closes !== null && entries.length === 0) this.#deps.onEmpty(closes === "late");
  }

  #clear(): void {
    if (this.#timer !== null) this.#deps.clearTimeout(this.#timer.id);
    this.#timer = null;
  }
}
