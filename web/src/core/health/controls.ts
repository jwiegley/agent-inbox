// What Health's controls take, and the little its screen decides beside its
// rows (the design, 5.5, 9.3 and section 8): Acknowledge on a device alarm,
// with its wait (AlarmAcks); the question before a Reload that would drop
// what only memory holds, a Positron draft or a personal item's kept letter
// sheet (ReloadAsked, reloadQuestion), which Settings' Reload asks too; whether an
// update is ready (updateIsReady); where `Review router` stands
// (reviewPlace); which row's value is a commit (isCommit); and which
// section names sessions (namesSessions). The
// components draw these and decide nothing.
//
// Two controls here come under John's pointer without a press of his on
// them. An alarm that is acknowledged leaves, and the next moves up to where
// it stood; the question opens over the very button that asked. So each
// takes nothing for SETTLE_MS after it came to its place (chat/still.ts's
// clock, one for each record), is drawn waiting meanwhile, and refuses a
// press made then whatever the drawing showed.
import { Asked } from "../app/asked";
import type { ReloadDrop, UpdateState, UpdateWatch } from "../app/update";
import { BottomStill } from "../chat/still";
import * as L from "../lines";
import { Cell } from "../observe";
import type { HealthRow, HealthSection } from "./screen";

// Whether hera serves another bundle than the page's own, as the watch of
// updates says: the freshness line then reads `Update ready`, and Reload is
// offered.
export function updateIsReady(state: UpdateState): boolean {
  return state === "ready";
}

// The key of the section `Review router` stands in: the router copy's.
const ROUTER = "router";

// The key of the section of `sections` that `Review router` stands in, the
// router copy's; null where the screen has no such section, as with no
// snapshot at all, and the button stands alone under the line.
export function reviewPlace(sections: readonly HealthSection[]): string | null {
  return sections.some((section) => section.key === ROUTER) ? ROUTER : null;
}

// Whether the value of `row` is a commit, which is drawn in the mono face:
// the gateway's own and the router copy's.
export function isCommit(row: HealthRow): boolean {
  return row.key === "commit";
}

// The key of the section of the sessions whose own questions hera cannot read (screen.ts).
const UNREAD = "unread_sessions";

// Whether `section` names sessions: the one of those whose own questions
// hera cannot read. Two things follow, and the screen does both. While such
// a section stands the screen is a view of the fleet, as a pane is, so that
// the snapshot is read and each session stands under its title and not
// under an id, which tells John nothing (his J99): in an opening that never
// showed the Fleet, and again after each purge. And each row's label there
// is a name that comes in an id's place while John reads, so it is drawn on
// one line and cut, and the row is as tall under either.
export function namesSessions(section: HealthSection): boolean {
  return section.key === UNREAD;
}

// Whether two lists name the same alarms in the same order.
function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

// The acknowledgements one Health screen starts (5.5). An alarm stands until
// John acknowledges it, and an acknowledged one is never raised again: so
// its Acknowledge takes a press only on an alarm the screen has drawn, only
// once the list of standing alarms has stood still for SETTLE_MS, never as
// the second click of a double click, and never while that alarm's own
// acknowledgement is under way. The screen tells this record of each drawing
// (`drew`), in the drawing itself, and draws again when `busy` changes and
// once the wait has had its time (`waitsFor`).
export class AlarmAcks {
  // The ids of the alarms whose acknowledgement is under way.
  readonly busy = new Cell<ReadonlySet<string>>(new Set<string>());

  readonly #now: () => number;
  readonly #still: BottomStill;
  readonly #onFault: ((error: unknown) => void) | undefined;
  // The ids of the alarms as last drawn, in their order.
  #ids: readonly string[] = [];

  // `now` is the page's clock, in milliseconds since the epoch; `onFault` is
  // handed what an acknowledgement rejects with and what a listener of
  // `busy` throws.
  constructor(now: () => number, onFault?: (error: unknown) => void) {
    this.#now = now;
    this.#still = new BottomStill(now);
    this.#onFault = onFault;
  }

  // The screen drew the alarms `ids`, in this order, now. A list that is not
  // the one last drawn has just come to its place, each alarm of it: the
  // wait begins anew. A list of none has no control, and begins none.
  drew(ids: readonly string[]): void {
    if (sameIds(ids, this.#ids)) return;
    this.#ids = [...ids];
    if (ids.length > 0) this.#still.moved();
  }

  // Whether the Acknowledge of the alarm `id` waits now, and is drawn so:
  // its acknowledgement is under way, or the list has just changed.
  waits(id: string): boolean {
    return this.busy.get().has(id) || (this.#ids.includes(id) && this.#still.waits());
  }

  // Whether the Acknowledge of the alarm `id` waits only because the list has
  // just changed, with no acknowledgement of it under way: it is then drawn
  // as ready (ui/look/Button.tsx, `settling`).
  settles(id: string): boolean {
    return !this.busy.get().has(id) && this.waits(id);
  }

  // How long from now until the list's wait has had its time, when the screen is to be drawn again; null while it does not wait.
  waitsFor(): number | null {
    return this.#ids.length > 0 && this.#still.waits() ? this.#still.until - this.#now() : null;
  }

  // A press on the Acknowledge of the alarm `id`, `clicks` being the click's
  // own count, 0 for a press of the keyboard: where it is taken,
  // `acknowledge` is run on that id and the control waits from here, before
  // anything is waited for, until it has ended. It says whether the press
  // was taken: not for an alarm the screen has not drawn, not while the
  // control waits, and not for the second click of a double click.
  run(id: string, clicks: number, acknowledge: (id: string) => Promise<unknown>): boolean {
    if (!this.#ids.includes(id) || this.waits(id) || clicks > 1) return false;
    this.#setBusy(new Set([...this.busy.get(), id]));
    void (async () => {
      try {
        await acknowledge(id);
      } catch (error) {
        this.#fault(error);
      } finally {
        this.#setBusy(new Set([...this.busy.get()].filter((one) => one !== id)));
      }
    })();
    return true;
  }

  // Sets `busy`. What a listener throws is handed on, and the press goes on.
  #setBusy(next: ReadonlySet<string>): void {
    try {
      this.busy.set(next);
    } catch (error) {
      this.#fault(error);
    }
  }

  // Hands `error` on. What `onFault` throws in turn has nowhere further to go.
  #fault(error: unknown): void {
    try {
      this.#onFault?.(error);
    } catch {
      // Nothing is left to tell.
    }
  }
}

// The question as a drawing shows it: the question, the name of its act, and whether that act waits.
export interface ReloadQuestion { question: string; action: string; waits: boolean }

// The question's line for what the Reload would drop: the Positron draft's,
// or the one for a reply begun on a personal item's letter sheet.
export function reloadQuestion(drop: ReloadDrop): string {
  return drop === "positronDraft" ? L.reloadDropsDraft : L.reloadDropsReply;
}

// John's Reload, and the question before one that would drop what only
// memory holds, a Positron draft or a personal item's kept letter sheet
// (9.3). Whether to ask, which of the two to ask about, and the reload
// itself, are the watch's of
// updates (app/update.ts): this record is the one way a screen reaches
// them, and adds the question's wait, which is the one record's of a
// question asked before an act (Asked of app/asked.ts), made over the watch
// as the question's holder. The question opens in John's tap on
// Reload, over that button: its act takes nothing for SETTLE_MS after the
// tap, is drawn waiting meanwhile, and `confirm` refuses a press made then.
// Cancel starts nothing and never waits.
//
// A sheet is a modal dialog, which the browser draws above the cover of a
// hidden page: the drawing that covers the root draws none (`drawn`), and
// the screen then lets the question go (`letGo`), as it does when it goes
// itself, so that none stands again, unasked, when the page is shown or the
// screen comes back. A question that stands already when a record is made
// waits from then.
//
// The watch reloads whatever the takeover came to, and rejects only where
// the page could not be told to reload: nothing here catches that, so that
// it is seen as the page's error it is.
export class ReloadAsked {
  readonly #update: Pick<UpdateWatch, "asked" | "reloadAsked" | "confirm" | "cancel">;
  // The question's wait and cover; the question itself is the watch's to hold.
  readonly #asked: Asked<ReloadDrop>;

  // `update` is the app's watch of updates; `now` the page's clock, in milliseconds since the epoch.
  constructor(update: Pick<UpdateWatch, "asked" | "reloadAsked" | "confirm" | "cancel">, now: () => number) {
    this.#update = update;
    this.#asked = new Asked<ReloadDrop>(now, undefined, update);
  }

  // John's tap on Reload: the wait of the question it may open begins now,
  // and the watch is asked, which asks first while a Positron draft or a
  // kept letter sheet is held and else reloads.
  ask(): void {
    this.#asked.began();
    void this.#update.reloadAsked();
  }

  // What stands in a drawing, `hidden` while the page is hidden and the root
  // covered: the question, or null for none.
  drawn(hidden: boolean): ReloadQuestion | null {
    const drawn = this.#asked.drawn(hidden);
    return drawn === null ? null : { question: reloadQuestion(drawn.what), action: L.reload, waits: drawn.waits };
  }

  // How long from now until the act's wait has had its time, when the screen is to be drawn again; null while it does not wait.
  waitsFor(): number | null {
    return this.#asked.waitsFor();
  }

  // John confirmed that what is held may go: the watch reloads. It says whether
  // the press was taken: not while the act waits, the question then left
  // standing, and not with none asked.
  confirm(): boolean {
    if (this.#asked.confirm() === null) return false;
    void this.#update.confirm();
    return true;
  }

  // Cancel, Escape, the scrim and the close button: the question closes and nothing reloads.
  cancel(): void {
    this.#update.cancel();
  }

  // The root is covered, or the screen has gone: a question that stands closes, and nothing reloads.
  letGo(): void {
    this.#asked.cancel();
  }
}
