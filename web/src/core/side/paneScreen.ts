// A pane's screen as one view of the device (S6.9; the design, 7.8): what
// the screen draws of the pane's model, and whose turn it is to read. The
// model reads only while this view's tab holds the lock `pane` for it
// (paneLease.ts): a view that is not shown, or that another view reads in
// place of, reads nothing and keeps no text. Nor does one whose page may
// show no text (`mayRead`), whatever a screen tells it: it asks the lease
// for nothing, and hands back a grant that comes then.
//
// The turn:
// - away: the view shows no pane. It is not on top, the page may not show
//   text (hidden, purged, idle), it was closed, or another view of its own
//   tab reads in its place. Nothing is drawn, and nothing is offered.
// - reading: the lease granted this view the pane, and the model's run goes.
// - elsewhere: a view of another window reads. The view draws the
//   other-window line, and Show it here asks for the pane.
//
// Whenever the turn is not `reading` the model's text is forgotten, so that
// a pane's text, a Positron session's included, is held by the one view that
// shows it and by no other (C1.6, S13.13). The line of a read that failed
// is handed on only by a view that reads (W7's Task 26): under `elsewhere`
// the view says where the pane is and nothing of its own last read, and
// under `away` it says nothing, but that its page is idle while it is.
import * as L from "../lines";
import { Cell } from "../observe";
import { parseWireTime } from "../wire/time";
import { attachCommand } from "./attach";
import { idleLine } from "./header";
import { paneDrawn } from "./pane";
import type { PaneDrawn, PaneModel } from "./pane";
import type { PaneLease, PaneViewer } from "./paneLease";

export type PaneTurn = "away" | "reading" | "elsewhere";

// What the screen draws, set whole, once for each change.
// - turn: whose turn it is, as the head of this file has it.
// - drawn: the model's text as a screen draws it (paneDrawn); null while
//   the model holds none.
// - asOf: `as of {time_s}`, the time hera captured that text, in the
//   screen's time zone; null without a text, and for a time that cannot be
//   read.
// - line: the one line over the pane's box. While the view holds no text
//   and its page may show none (`mayRead`), that the page is idle (idleLine
//   of header.ts), first and whatever else would stand. Else the model's
//   line, why the pane could not be read, and only while the turn is
//   `reading`: the model keeps that line until a read works, through the
//   forgetting of its text too, and a view that reads nothing says nothing
//   of a read. Null otherwise.
// - elsewhere: the other-window line while the turn is `elsewhere`, else null.
//
// Whether Copy has a command is no part of it: the host may be learned, or
// lost at a purge, with no change of the view, so the screen asks `attach()`
// at each drawing.
export interface PaneScreenView { turn: PaneTurn; drawn: PaneDrawn | null; asOf: string | null; line: string | null; elsewhere: string | null }

// What the model is handed.
// - pane: the session's pane, which this model alone runs.
// - lease: the tab's lease.
// - sessionId: the session whose pane this is.
// - host: the session's host as the page knows it now; null while it does
//   not.
// - mayRead: whether the page may show text now (the session's rule: the
//   page visible, not purged for idleness, the pairing in force). While it
//   says no the view reads nothing and holds no lock.
// - timeZone: the IANA name of the zone the capture's time is drawn in.
// - onFault: handed what a listener of `view` throws, so that no listener
//   stops a turn, a hiding or a purge.
export interface PaneScreenDeps {
  pane: PaneModel;
  lease: PaneLease;
  sessionId: string;
  host: () => string | null;
  mayRead: () => boolean;
  timeZone: string;
  onFault?: (error: unknown) => void;
}

export class PaneScreenModel implements PaneViewer {
  // What the screen draws. Only this model sets it.
  readonly view: Cell<PaneScreenView>;

  readonly #deps: PaneScreenDeps;
  readonly #unsubscribe: () => void;
  #turn: PaneTurn = "away";
  // Whether the view wants the pane: it was told it is shown, and has not been hidden, purged or closed since.
  #shown = false;
  #closed = false;

  constructor(deps: PaneScreenDeps) {
    this.#deps = deps;
    this.view = new Cell(this.#viewNow());
    this.#unsubscribe = deps.pane.state.subscribe(() => this.#draw());
  }

  // Whether the screen is on top and the page may show text
  // (`session.shows`). Shown, the view enters the lease, once; not shown, it
  // leaves it, its text is forgotten and its turn is `away`. Telling it that
  // it is shown while it is changes nothing. A view told that it is shown
  // while the page may show no text (`mayRead`) is told that it is not: the
  // rule is this model's, whatever the screen that tells it reads. A view
  // told that it is shown is drawn at once, before the lease's answer: the
  // page may show text again, and the idle line goes with that.
  setShown(shows: boolean): void {
    if (this.#closed) return;
    if (!shows || !this.#deps.mayRead()) {
      this.#away();
      return;
    }
    if (this.#shown) return;
    this.#shown = true;
    try {
      this.#draw();
    } finally {
      void this.#deps.lease.enter(this);
    }
  }

  // Show it here: asks for the pane, from this tab's other view or from
  // another window (the lease's rule 3). Resolves as the lease's `takeOver`
  // does, at once for a view that is not shown and while the page may show
  // no text, when nothing is asked; it never rejects.
  showHere(): Promise<void> {
    if (this.#closed || !this.#shown || !this.#deps.mayRead()) return Promise.resolve();
    return this.#deps.lease.takeOver(this);
  }

  // The command that attaches a terminal to the session, for Copy; null while the session's host is not known, and for a host no command is made of (attach.ts).
  attach(): string | null {
    const host = this.#deps.host();
    return host === null ? null : attachCommand(host, this.#deps.sessionId);
  }

  // The lease's word: the pane is this view's to read until `signal` aborts,
  // the first read `firstWaitMs` from now. The run is started whatever a
  // listener of the view does. A grant that comes while the page may show no
  // text is handed back: the view leaves the lease, so that no lock is held
  // for a view that may not read, and it reads again only once it is told
  // that it is shown.
  granted(signal: AbortSignal, firstWaitMs: number): void {
    if (this.#closed || !this.#shown) return;
    if (!this.#deps.mayRead()) {
      this.#away();
      return;
    }
    this.#turn = "reading";
    try {
      this.#draw();
    } finally {
      void this.#deps.pane.run(signal, firstWaitMs);
    }
  }

  // The lease's word: another view reads, of this tab (`here`: the turn is
  // `away`) or of another window (`elsewhere`). The text is forgotten, and
  // nothing is read while either stands.
  refused(by: "here" | "elsewhere"): void {
    if (this.#closed || !this.#shown) return;
    this.#turn = by === "here" ? "away" : "elsewhere";
    try {
      this.#deps.pane.forgetText();
    } finally {
      this.#draw();
    }
  }

  // A purge of the page's text (C1.6): as `setShown(false)`. The view reads
  // again only once it is told that it is shown.
  purged(): void {
    if (!this.#closed) this.#away();
  }

  // The screen is gone, or its pairing ended: as `setShown(false)`, for good.
  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    try {
      this.#away();
    } finally {
      this.#unsubscribe();
    }
  }

  // The view shows no pane any more. Its own fields first, then the text,
  // which ends the run; and the lease is left whatever a listener did, so
  // that the lock never outlives the view.
  #away(): void {
    this.#shown = false;
    this.#turn = "away";
    try {
      this.#deps.pane.forgetText();
    } finally {
      try {
        this.#deps.lease.leave(this);
      } finally {
        this.#draw();
      }
    }
  }

  // What the screen draws now, of the turn and of what the pane's model holds.
  #viewNow(): PaneScreenView {
    const { text, capturedAt, line } = this.#deps.pane.state.get();
    const captured = capturedAt === null ? null : parseWireTime(capturedAt);
    return {
      turn: this.#turn,
      drawn: text === null ? null : paneDrawn(text),
      asOf: captured === null ? null : L.asOf(L.hms(captured, this.#deps.timeZone)),
      line: idleLine({ held: text !== null, idle: !this.#deps.mayRead() }) ?? (this.#turn === "reading" ? line : null),
      elsewhere: this.#turn === "elsewhere" ? L.paneOpenElsewhere : null,
    };
  }

  // Sets the view, when what is drawn differs from what it holds. What a
  // listener throws is handed to `onFault`: the view is set all the same,
  // and whoever changed it goes on.
  #draw(): void {
    const held = this.view.get(), next = this.#viewNow();
    if (held.turn === next.turn && held.drawn?.text === next.drawn?.text && held.drawn?.cut === next.drawn?.cut && held.asOf === next.asOf
      && held.line === next.line && held.elsewhere === next.elsewhere) return;
    try {
      this.view.set(next);
    } catch (error) {
      this.#deps.onFault?.(error);
    }
  }
}
