// What stands over the app, and what the page says of itself (the design,
// section 8 and 9.3; S11): the key map's sheet or the command palette, one
// at a time, over whatever screen is in front (AppOver); what the page
// shows now, which the watch of updates asks before a tab reloads by
// itself (screenNow), with the holder the page's start makes of it and the
// root fills (ScreenHolder); and what the page stands at, by which a chat or
// an item that the palette asked for is judged once hera has answered
// (standsAt).
//
// The two sheets are no screen's: `?` and the palette's key open them on
// every screen, and so do the two buttons at Settings' foot. The root opens
// and shuts them here, draws what `drawn` gives it, and keeps no such state
// of its own: what keeps a key from the screen behind a sheet is then this
// record's `covers`, plain code that a test runs.
//
// Nothing here is kept beyond the page, and nothing asks. The record holds
// which sheet stands, the control that opened it, and, from a choice in the
// palette until the page has drawn without the palette, what was chosen.
// The palette lists a Positron session's title, and its field holds what
// John typed: at a purge of Positron text (C1.6) the record closes whatever
// stands and drops what is owed, so that neither outlives the purge.
import { Cell } from "../observe";
import { sideScreenOf, topKey } from "../side/screens";
import { routePath } from "./routes";
import type { HistoryState, Route } from "./routes";
import type { ScreenNow } from "./session";

// The two sheets, each by the word its dialog's `data-sheet` carries: the key map's, and the command palette.
export type AppSheet = "keys" | "palette";

// What a drawing shows over the app: the sheet, and the control that opened
// it, which takes the focus back, as the root names it (`O`, an element of
// the page); null for a sheet a key opened, where the browser's own return
// of the focus stands.
export interface AppOverDrawn<O> { sheet: AppSheet; opener: O | null }

// What stands over the app. `O` is the root's name for a control of the
// page, and `T` for what a choice in the palette owes it.
//
// A sheet is a modal dialog, which the browser draws above the cover of a
// hidden page: the drawing that covers the root draws none, and lets go of
// it, and of what a choice owed, for good, so that neither is there again,
// unasked, when the page is shown.
//
// An entry of the palette is taken only once the palette has gone from the
// page (`choose`, `due`): the dialog gives the focus back as it closes, and
// an act that moved the focus before that, into a search field or a
// composer, would lose it again.
//
// An open, a shut, a choice and a purge that closed something move
// `changes` on, by which a root that reads it is drawn again; letting go in
// `drawn` changes no cell, since the drawing that asked is the one that
// draws without the sheet. What is held goes first and the listeners are
// told after; what a listener throws is handed to `onFault`, so that none
// stops an open, a close or a purge.
export class AppOver<O, T> {
  // Counts the opens, the shuts and the choices.
  readonly changes = new Cell(0);

  readonly #onFault: ((error: unknown) => void) | undefined;
  readonly #unsubscribe: () => void;
  // The sheet that stands, with the control that opened it; null for none.
  #standing: AppOverDrawn<O> | null = null;
  // What a choice in the palette owes the page, until it is handed over; null for nothing.
  #owed: T | null = null;
  #gone = false;

  // `purges` is the session's count of purges of Positron text; `onFault` is
  // handed what a listener of `changes` throws.
  constructor(purges: { subscribe: (listener: (count: number) => void) => () => void }, onFault?: (error: unknown) => void) {
    this.#onFault = onFault;
    this.#unsubscribe = purges.subscribe(() => {
      const stood = this.#standing !== null || this.#owed !== null;
      this.#standing = null;
      this.#owed = null;
      if (stood) this.#moved();
    });
  }

  // Opens `sheet`, `opener` being the control that asked for it, in place of
  // the other where that stands. It says whether it opened: not once the
  // root has gone.
  open(sheet: AppSheet, opener: O | null): boolean {
    if (this.#gone) return false;
    this.#standing = { sheet, opener };
    this.#moved();
    return true;
  }

  // Escape, Cancel, the scrim and the close button: the sheet that stands is closed. It says whether one stood.
  shut(): boolean {
    if (this.#standing === null) return false;
    this.#standing = null;
    this.#moved();
    return true;
  }

  // An entry of the palette was chosen: the palette is closed, and `what`
  // is owed the page until `due` hands it over. It says whether the choice
  // was taken: only while the palette stands, so that the second click of a
  // hurried double click, and a choice made as a purge closed the palette,
  // is none.
  choose(what: T): boolean {
    if (this.#standing?.sheet !== "palette") return false;
    this.#standing = null;
    this.#owed = what;
    this.#moved();
    return true;
  }

  // What a choice in the palette owes the page, handed over once: the root
  // asks once it has drawn without the palette. Null for nothing owed.
  due(): T | null {
    const owed = this.#owed;
    this.#owed = null;
    return owed;
  }

  // Whether a sheet stands over the app: under it only Escape, and the
  // palette's own arrows, reach the page (section 8). It is asked at each
  // press, and says so from the open itself, drawn yet or not.
  covers(): boolean {
    return this.#standing !== null;
  }

  // The sheet that stands; null for none.
  get sheet(): AppSheet | null {
    return this.#standing?.sheet ?? null;
  }

  // What stands in a drawing, `hidden` while the page is hidden and the
  // root covered: the sheet with its opener, or null for none. Under the
  // cover the sheet, and what a choice owed, is let go of here, for good.
  drawn(hidden: boolean): AppOverDrawn<O> | null {
    if (hidden) {
      this.#standing = null;
      this.#owed = null;
    }
    return this.#standing;
  }

  // The root has gone, or its pairing's session has: nothing stands, nothing is owed, no purge is heard and nothing opens again.
  gone(): void {
    this.#gone = true;
    this.#standing = null;
    this.#owed = null;
    this.#unsubscribe();
  }

  // Tells the listeners of a change. What one throws is handed on, and whoever opened or closed goes on.
  #moved(): void {
    try {
      this.changes.set(this.changes.get() + 1);
    } catch (error) {
      try {
        this.#onFault?.(error);
      } catch {
        // Nothing is left to tell.
      }
    }
  }
}

// What the page shows now (9.3), on the route `route` with the entry in
// front holding `state` (as cleanHistoryState gave it), `sheet` saying
// whether any sheet is open, which the root reads of the screen in front,
// of the record above and of the page: the route's name; whether something
// stands over that route's root, as an item's screen does over the
// stream's, and a side screen, a pane, a session's detail, a steward's or a
// topic, over the root it was pushed at; and the sheet.
export function screenNow(route: Route, state: HistoryState, sheet: boolean): ScreenNow {
  return { route: route.name, overRoot: route.name === "item" || sideScreenOf(state) !== null, sheetOpen: sheet };
}

// The holder of what the page shows now. The page's start makes one before
// anything is drawn and hands the app its `now`; the root fills it once it
// stands, with a function that reads the page at each asking. Until then,
// and once the root has gone, it answers the stream's root with nothing
// over it and no sheet, each time a value of its own.
export class ScreenHolder {
  // What the root gave; null while no root stands.
  #read: (() => ScreenNow) | null = null;

  // The root says what the page shows from now on, by `read`. The function
  // returned ends that, and only where `read` is still the one in force: a
  // root drawn anew fills the holder before the one it replaces has gone.
  fill(read: () => ScreenNow): () => void {
    this.#read = read;
    return () => {
      if (this.#read === read) this.#read = null;
    };
  }

  // What the page shows now.
  now(): ScreenNow {
    return this.#read === null ? { route: "stream", overRoot: false, sheetOpen: false } : this.#read();
  }
}

// What the page stands at: the path of `route`, and what stands on top
// there by `state` (topKey of side/screens.ts: `list` for nothing). A chat
// or an item that the palette asked hera for arrives only while this still
// reads as it did at the asking (chatArrives), so that neither comes over a
// root, an item or a side screen John went to meanwhile.
export function standsAt(route: Route, state: HistoryState): string {
  return routePath(route) + " " + topKey(sideScreenOf(state));
}
