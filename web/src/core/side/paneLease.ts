// One pane view for the device (the design, 7.8; C3.2): a view at 2 s spends
// the device's whole budget of pane reads, so two would meet hera's 429 for
// good. The view that polls holds the exclusive lock `pane`, which every tab
// and window of the browser shares; any other view polls nothing and draws
// the other-window line, until Show it here asks for the pane over the
// channel. Natively one app had one pane view: this is new with the design.
//
// A tab has one lease (the session's), and a view of that tab is a viewer of
// it. The lease's rule:
// 1. `enter(v)`: `v` wants to poll. Where this tab holds the lock for
//    another viewer `w`, `w`'s signal is aborted, `w` is told
//    `refused("here")`, and `v` is granted under the same hold, with the
//    hand-over's wait. Else the tab asks for the lock without waiting:
//    refused, `v` is told `refused("elsewhere")`; granted, `v` is told
//    `granted(signal, wait)`, and the lock is held until the tab lets it go
//    (rules 2, 4 and 5). Two viewers that ask before the answer came share
//    the one request. A viewer that left while the answer was on its way is
//    told nothing, and a lock granted for nobody is let go at once. Where
//    the tab has just let the lock go and the browser has not freed it yet
//    (below), the tab asks once it is free: until then its own hold would
//    refuse it. The wait of a lock that was found free is what is left of
//    hera's gap since the tab last let the lock go, nothing once the gap
//    has passed; that of a lock which came behind the tab's own hold on
//    its way out is the whole hand-over (below).
// 2. `leave(v)`: `v` wants no more, and is told nothing. Where `v` holds,
//    its signal is aborted; the viewer of this tab that was displaced last
//    and still wants is then granted under the same hold, with the
//    hand-over's wait, and where there is none the lock is let go.
// 3. `takeOver(v)`: Show it here. Where this tab holds, as `enter`. Else the
//    tab posts `{"t":"pane","op":"take"}` on the channel and asks for the
//    lock, waiting for it; until it comes `v` stays refused, and so is any
//    viewer that enters meanwhile, with no asking of its own. A tab keeps at
//    most one waiting request: a second take-over while one waits posts
//    again and changes only who is wanted.
// 4. A tab that hears `{"t":"pane","op":"take"}` while it holds the lock
//    aborts its holder's signal, tells every viewer it has
//    `refused("elsewhere")`, and lets the lock go. A tab that does not hold
//    ignores it, and so does every tab for a message of any other shape but
//    a read told (below, "Another window's read").
// 5. `stop()`: the pairing ended. As `leave` for every viewer, whoever holds
//    or waits; the subscription to the channel ends, and a viewer that asks
//    afterwards is told nothing.
//
// So, while a tab holds the lock, the viewer that asked last reads and every
// other viewer of the tab has been told `here`; while it does not, every
// viewer whose answer has come has been told `elsewhere`.
//
// A hold on its way out. A browser frees a lock only once the promise its
// callback returned has settled, some jobs after the tab resolved it, and a
// request made before then meets the tab's own hold: without waiting it
// would be refused, and its viewers told of another window where there is
// none, with nothing to ask again for them. So a tab that let the lock go
// asks without waiting only once that hold's request has settled, which a
// port does when the lock is free (core/ports.ts, src/ports.ts): a view
// hidden and shown again, or one screen closed and the next shown, in one
// turn, reads. Where another window waited for the lock, it has it by then,
// and `elsewhere` is true. A take-over waits for the lock in any case.
//
// The hand-over's wait keeps the device's captures apart (C3.2: never two
// within a second), whoever read last. It is hera's second for a device's
// captures and a quarter second over (PANE_HANDOVER_MS), since two requests
// sent a second apart can reach hera less than a second apart. A viewer
// granted where another view may just have read waits before its first
// read, by one clock, the moment the tab last let the lock go:
//
// - The whole hand-over from the grant, for a viewer granted under a hold
//   another viewer of the tab had, one whose tab took the pane over, and
//   one whose asking stood behind the tab's own hold on its way out: the
//   view before it read until the moment it went, which is the grant's.
// - What is left of the hand-over since the tab last let the lock go, or
//   since the latest read it knows of where that was later, for a viewer
//   granted a lock that was free when the tab asked: one pane left and the
//   next opened, the detail taking the pane the inspector showed a drawing
//   before, or a pane opened here a moment after another window left its
//   own. Nothing once the hand-over has passed since then; the whole of it
//   where the clock was set back meanwhile, or reads no number, or a read
//   was told at a time ahead of it, since such a clock says nothing of how
//   long ago that was.
// - A lease counts its own making as a letting go. The document before
//   this one, the page before a reload on an open pane or the pairing this
//   one replaced, can have read no later than the moment this lease was
//   made, so a page just loaded asks its first pane no sooner than the
//   hand-over after that.
//
// The tab remembers its letting go by its clock, and asks nobody who read
// under the hold: one that came for nobody counts as any other.
//
// Another window's read (W7's Task 26). A tab that did not hold the lock
// knew nothing of the view that did: a window that opened a pane within
// hera's gap of ANOTHER window's last read read at once, and met hera's 429
// once. So each read of a pane is told: the session tells its tab's lease as
// the read is asked (`reading`), and the lease notes the moment and posts
// `{"t":"pane-read","at":<milliseconds>}` on the channel, the device's
// clock as every window of the browser reads it. A lease that hears one
// keeps the latest. A viewer granted a lock that was free then waits what
// is left of the hand-over since the latest moment a view may have read:
// its own tab's last letting go, or the latest read known, this window's or
// another's (`#restOfGap`). The message holds a time and nothing of a
// session; nothing is kept for a tab but in its memory (the design, 7.3).
//
// What a tab cannot know stays as it was. A read told on the channel that
// this tab did not hear, as one posted before its page was loaded, is not
// known here: the lease's own making stands for it. Nor can a clock see
// hera's own refusal of a read while the device's capture of the pane left
// is still in flight at hera: that is no gap between two requests of this
// device's. The pane's model waits such a 429 out with nothing shown
// (core/side/pane.ts).
//
// What a viewer throws when it is told is handed to `onFault` and stops
// nothing: the next viewer is told, and the lock is let go, all the same. A
// request the browser refuses is handed there too, and leaves the pane not
// this tab's to read: its viewers are told `elsewhere`, since a tab that
// cannot ask for the lock cannot know that no other view reads.
//
// Where the browser has no Web Locks every request is granted at once
// (src/ports.ts), so each tab polls by itself there, as it would without
// this coordination.
import { LOCK_PANE } from "../ports";
import type { ChannelPort, LockPort } from "../ports";
import type { JsonValue } from "../wire/json";

// How long a viewer that takes the pane from another view waits before its
// first read, and how long after a read of the device's, this window's or
// another's, the next view's first may follow: hera's gap for a device's
// captures, 1,000 ms (the gateway's
// limits.py: PANE_GAP_PER_MINUTE = 60 with a bucket of one, so one capture
// a second), and 250 ms over, since two requests sent a second apart can
// reach hera less than a second apart.
export const PANE_HANDOVER_MS = 1_250;

// A view that wants to poll a pane, as its tab's lease tells it of its turn.
// - granted: the pane is this view's to read until `signal` aborts, the
//   first read `firstWaitMs` from now.
// - refused: another view reads: one of this tab (`here`), under which this
//   view shows nothing, or one of another window (`elsewhere`), which this
//   view says, and offers Show it here. Its signal, where it had one, has
//   aborted by then.
export interface PaneViewer { granted(signal: AbortSignal, firstWaitMs: number): void; refused(by: "here" | "elsewhere"): void }

// What a lease is handed.
// - locks, channel: the browser's locks and the channel `inbox`, shared by
//   its tabs and windows.
// - now: the device's clock, in milliseconds, by which the tab remembers
//   when it last let the lock go, and tells and hears when a pane was read.
//   It is read once as the lease is made.
// - onFault: handed what a viewer throws when it is told, and what a
//   browser that refuses a request rejects with.
export interface PaneLeaseDeps { locks: LockPort; channel: ChannelPort; now: () => number; onFault?: (error: unknown) => void }

// A viewer that wants, and what it was told last; null until its first answer has come.
interface Wanter { readonly viewer: PaneViewer; told: "granted" | "here" | "elsewhere" | null }

// Whether `message`, as another tab posted it, asks for the pane: `{"t":"pane","op":"take"}`.
function isTake(message: JsonValue): boolean {
  if (typeof message !== "object" || message === null || Array.isArray(message)) return false;
  return message["t"] === "pane" && message["op"] === "take";
}

// When the read of a pane was made that `message`, as another tab posted
// it, tells of: the `at` of `{"t":"pane-read","at":<milliseconds>}`, on the
// device's clock. Null for a message of any other shape, one whose `at` is
// no number among them.
function readTold(message: JsonValue): number | null {
  if (typeof message !== "object" || message === null || Array.isArray(message) || message["t"] !== "pane-read") return null;
  const at = message["at"];
  return typeof at === "number" && Number.isFinite(at) ? at : null;
}

export class PaneLease {
  readonly #deps: PaneLeaseDeps;
  readonly #unsubscribe: () => void;
  // The viewers of this tab that want to poll, in the order they asked last: the last one is whom the tab polls for.
  #wanting: Wanter[] = [];
  // The viewer granted, and the end of its turn; null while nobody of this tab reads.
  #holder: { readonly wanter: Wanter; readonly turn: AbortController } | null = null;
  // Lets the lock go: it resolves the promise the lock's callback returned, and notes the hold as on its way out. Null while the tab does not hold the lock.
  #release: (() => void) | null = null;
  // The hold the tab let go last, while the browser has not freed its lock: it settles when the lock is free. Null while no hold is on its way out.
  #freeing: Promise<void> | null = null;
  // When the tab last let the lock go, by the clock it was handed: the moment the lease was made, until it has.
  #letGoAt: number;
  // When the latest read of a pane that this tab knows of was made, its own or one another window told; null while it knows of none.
  #readAt: number | null = null;
  // The request on its way, at most one: whether it waits for the lock (a take-over's) or not (an entering's), and its answer's coming.
  #request: { readonly waits: boolean; readonly answered: Promise<void> } | null = null;
  #stopped = false;

  constructor(deps: PaneLeaseDeps) {
    this.#deps = deps;
    // The document before this one can have read no later than now.
    this.#letGoAt = deps.now();
    this.#unsubscribe = deps.channel.subscribe((message) => {
      if (isTake(message)) this.#taken();
      else this.#known(readTold(message));
    });
  }

  // A view of this tab reads a pane now: the session's word, at each read
  // as it is asked. The moment is noted, and told to the other windows, a
  // time and nothing else. A clock that reads no number tells nothing, and
  // neither does a lease that was stopped.
  reading(): void {
    if (this.#stopped) return;
    const at = this.#deps.now();
    if (!Number.isFinite(at)) return;
    this.#known(at);
    this.#deps.channel.post({ t: "pane-read", at });
  }

  // A read made at `at` is known, where `at` is a moment: the latest known is kept.
  #known(at: number | null): void {
    if (at !== null && (this.#readAt === null || at > this.#readAt)) this.#readAt = at;
  }

  // `viewer` wants to poll (rule 1). Resolves once it has been told, or has
  // left; it never rejects.
  enter(viewer: PaneViewer): Promise<void> {
    if (this.#stopped) return Promise.resolve();
    this.#wants(viewer);
    if (this.#release !== null || this.#request?.waits === true) {
      // Held here, or awaited from elsewhere: there is nothing to ask.
      this.#arrange(PANE_HANDOVER_MS);
      return Promise.resolve();
    }
    return this.#request?.answered ?? this.#ask(false);
  }

  // `viewer` wants no more: it was closed, hidden or purged (rule 2).
  leave(viewer: PaneViewer): void {
    const at = this.#wanting.findIndex((wanter) => wanter.viewer === viewer);
    if (at < 0) return;
    const [left] = this.#wanting.splice(at, 1);
    const was = this.#holder;
    try {
      if (was !== null && was.wanter === left) {
        this.#holder = null;
        was.turn.abort();
      }
    } finally {
      if (this.#release !== null) this.#arrange(PANE_HANDOVER_MS);
    }
  }

  // Show it here, for `viewer` (rule 3). Resolves once the tab's request has
  // been answered and `viewer` told, or at once where the tab holds; it
  // never rejects. It may never resolve: a lock nobody lets go never comes.
  async takeOver(viewer: PaneViewer): Promise<void> {
    if (this.#stopped) return;
    this.#wants(viewer);
    // An entering's answer first: where the lock came with it there is nothing to take.
    while (this.#request !== null && !this.#request.waits) await this.#request.answered;
    if (this.#stopped || !this.#wanting.some((wanter) => wanter.viewer === viewer)) return;
    if (this.#release !== null) {
      this.#arrange(PANE_HANDOVER_MS);
      return;
    }
    this.#deps.channel.post({ t: "pane", op: "take" });
    const answered = this.#request?.answered ?? this.#ask(true);
    // A viewer that was told nothing yet learns where the pane is.
    this.#arrange(PANE_HANDOVER_MS);
    await answered;
  }

  // The pairing ended (rule 5).
  stop(): void {
    if (this.#stopped) return;
    this.#stopped = true;
    this.#wanting = [];
    try {
      this.#unsubscribe();
    } finally {
      this.#letGo();
    }
  }

  // `viewer` is the one that asked last: the last of those that want, with what it was told kept.
  #wants(viewer: PaneViewer): void {
    const at = this.#wanting.findIndex((wanter) => wanter.viewer === viewer);
    const wanter = at < 0 ? { viewer, told: null } : this.#wanting.splice(at, 1)[0];
    if (wanter !== undefined) this.#wanting.push(wanter);
  }

  // Asks for the lock, waiting for it or not, and resolves once the answer
  // has come and the viewers have been told. The lock's callback returns a
  // promise that the lease resolves when it lets go, so the lock is held
  // exactly as long as `#release` stands. An asking that does not wait is
  // made once a hold on its way out is free; it is the tab's request from
  // now all the same, so that whoever asks meanwhile shares it. The lock
  // that comes to an asking which waited, for another window's hold or for
  // this tab's own on its way out, comes after a view that read until that
  // moment: its viewer waits the whole hand-over. One that was free when it
  // was asked for waits what is left of the hand-over since the tab last
  // let go (`#restOfGap`).
  #ask(waits: boolean): Promise<void> {
    let told: () => void = () => {}, freed: () => void = () => {};
    const answered = new Promise<void>((resolve) => {
      told = resolve;
    });
    // Settles once the request has: where the lock came, once it is free again.
    const over = new Promise<void>((resolve) => {
      freed = resolve;
    });
    const mine = { waits, answered };
    this.#request = mine;
    // The tab's own hold on its way out, behind which an asking that does not wait stands; null where there is none.
    const freeing = waits ? null : this.#freeing;
    const place = (): void => {
      this.#deps.locks
        .request(LOCK_PANE, waits ? { mode: "exclusive" } : { mode: "exclusive", ifAvailable: true }, (granted) => {
          if (this.#request === mine) this.#request = null;
          try {
            return this.#answered(granted, waits || freeing !== null ? PANE_HANDOVER_MS : this.#restOfGap(), over);
          } finally {
            told();
          }
        })
        // A browser that refuses the request holds nothing for the tab: the pane is not this tab's to read.
        .catch((error: unknown) => {
          if (this.#request === mine) this.#request = null;
          this.#fault(error);
          if (this.#release === null && this.#request === null) this.#arrange(0);
          told();
        })
        .finally(freed);
    };
    if (freeing === null) place();
    else void freeing.then(place);
    return answered;
  }

  // The lock's answer, and what the lock's callback returns: a promise that
  // resolves when the tab lets the lock go, at once where the lock did not
  // come. A lock that comes when nobody wants it any more is let go in the
  // arranging, before the promise is returned. `over` is the request's own
  // settling: from the letting go until it settles, the hold is on its way
  // out. The moment of the letting go is noted, and the lock is let go
  // whatever the clock does.
  #answered(granted: boolean, firstWaitMs: number, over: Promise<void>): Promise<void> {
    if (!granted) {
      this.#arrange(0);
      return Promise.resolve();
    }
    return new Promise<void>((release) => {
      this.#release = () => {
        this.#freeing = over;
        void over.then(() => {
          if (this.#freeing === over) this.#freeing = null;
        });
        try {
          this.#letGoAt = this.#deps.now();
        } finally {
          release();
        }
      };
      this.#arrange(firstWaitMs);
    });
  }

  // What is left of the hand-over since the latest moment a view may have
  // read: the tab's last letting go of the lock, its own making among them,
  // since the view that held it may have read until then; or the latest
  // read the tab knows of, its own or another window's, where that is the
  // later. Nothing once the hand-over has passed. The whole of it where the
  // clock reads a time before that moment, or no number at all: a clock
  // that was set back says nothing of how long ago it was, and neither does
  // a read told at a time ahead of this clock.
  #restOfGap(): number {
    const last = this.#readAt === null ? this.#letGoAt : Math.max(this.#letGoAt, this.#readAt);
    const rest = last + PANE_HANDOVER_MS - this.#deps.now();
    return rest <= PANE_HANDOVER_MS ? Math.max(0, rest) : PANE_HANDOVER_MS;
  }

  // Another tab asked for the pane (rule 4).
  #taken(): void {
    const release = this.#release, was = this.#holder;
    if (release === null) return;
    this.#release = null;
    this.#holder = null;
    try {
      was?.turn.abort();
      this.#arrange(0);
    } finally {
      release();
    }
  }

  // Ends the holder's turn, where there is one, and lets the lock go, where the tab holds it.
  #letGo(): void {
    const release = this.#release, was = this.#holder;
    this.#release = null;
    this.#holder = null;
    try {
      was?.turn.abort();
    } finally {
      release?.();
    }
  }

  // Tells the viewers what the tab's hold means for each, one at a time and
  // each only what it has not been told: without the lock, that the pane is
  // elsewhere; with it, the holder's turn ended where another viewer asked
  // last, every viewer but the last told `here`, and the last one granted,
  // its first read `firstWaitMs` from now. With the lock and nobody who
  // wants, the lock is let go. What a viewer was told is noted before it is
  // told, so that whatever it does when told, entering or leaving among it,
  // finds the lease in order and is not undone here.
  #arrange(firstWaitMs: number): void {
    for (;;) {
      if (this.#release === null) {
        const untold = this.#wanting.find((wanter) => wanter.told !== "elsewhere");
        if (untold === undefined) return;
        untold.told = "elsewhere";
        this.#tell(() => untold.viewer.refused("elsewhere"));
        continue;
      }
      const last = this.#wanting.at(-1);
      if (last === undefined) {
        this.#letGo();
        return;
      }
      const was = this.#holder;
      if (was !== null && was.wanter !== last) {
        this.#holder = null;
        was.turn.abort();
        continue;
      }
      const displaced = this.#wanting.find((wanter) => wanter !== last && wanter.told !== "here");
      if (displaced !== undefined) {
        displaced.told = "here";
        this.#tell(() => displaced.viewer.refused("here"));
        continue;
      }
      if (was !== null) return;
      const turn = new AbortController();
      this.#holder = { wanter: last, turn };
      last.told = "granted";
      this.#tell(() => last.viewer.granted(turn.signal, firstWaitMs));
    }
  }

  // Tells a viewer, and hands what it throws to `onFault`.
  #tell(telling: () => void): void {
    try {
      telling();
    } catch (error) {
      this.#fault(error);
    }
  }

  // Hands `error` to `onFault`. What `onFault` itself throws goes nowhere:
  // it is the last place a fault is told, and nothing thrown there may keep
  // a viewer from its answer or the lock from its release.
  #fault(error: unknown): void {
    try {
      this.#deps.onFault?.(error);
    } catch {
      // Nowhere is left to tell it.
    }
  }
}
