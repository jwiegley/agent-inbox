// The page's arrival at hera, and what a press made before it waits for.
//
// A document that has just loaded draws its items from the cache at once,
// and its engine is not `live` until its first sync is in and its stream
// open. The session calls every state but `live` offline (session.ts), so a
// press in those first moments was taken as one made with hera out of
// reach: a routine answer went to the outbox under `Queued: sends when hera
// answers`, and any other was refused with `Offline: answer it when hera is
// reachable.`, though hera was in reach and answered a moment later (found
// on the live site, 2026-12-04: a page opened by a link to an item, and a
// press on an answer right after).
//
// Measured on the fixture that day, from the document's start: the engine
// is live after 66 to 412 ms in desktop Chromium and after about 105 ms in
// phone WebKit, and an option takes a press from about 330 to 530 ms, once
// its first drawing has stood its 300 ms; so there the page is nearly always
// live first, and now and then is not. With the first sync's answer held
// back 2.5 s, as a long stream over a phone's network holds it, every press
// between 0.35 s and 2.6 s met a page that was not live.
//
// So a press made while the engine is on its way to hera waits for the
// engine to say where it stands, and is then taken as any press is: sent,
// where hera is heard; and where the engine found hera out of reach, kept in
// the outbox or refused, as before. It waits ARRIVAL_MS at the most, from
// when the engine set out, and a press made later than that is taken at
// once, as before.
//
// The engine is on its way while it syncs, resyncs or opens its stream, and
// only where it set out from the page's start, from a hidden page shown
// again, or from `live`. A try that follows a backoff is no arrival: hera
// was found out of reach, and a press then is taken at once, as one made
// with hera out of reach always was.
import type { SyncState } from "../net/sync";

// How long a press waits for the page to be live, at the most, from when
// the engine set out for hera: some ten times what the fixture's arrival
// takes at its slowest, and twice the slow sync measured (above). A call
// itself gives up after 15 s; a press that has waited this long says what
// the page knows, which is that hera is not heard.
export const ARRIVAL_MS = 5_000;

// Whether the engine is on its way to hera in `state`: it asks her, and has not heard yet.
function onItsWay(state: SyncState["name"]): boolean {
  return state === "syncing" || state === "resyncing" || state === "connecting";
}

// The browser's timers, by which the wait ends where the engine says nothing
// in time; and `over`, which is told when it ended so, at the bound's end
// and by no word of the engine's: nothing else then tells a screen to look
// again.
export interface ArrivalDeps {
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (id: unknown) => void;
  over?: () => void;
}

// One session's record of its engine's arrival. The session tells it each
// state of the engine (`changed`) and its own end (`end`); the answer flow
// asks it, before a press is taken, what the press waits for (`wait`).
export class Arrival {
  readonly #deps: ArrivalDeps;
  // Whether the engine is on its way now, by the state last told.
  #running = false;
  // Whether the engine found hera out of reach, and has not heard her or been hidden since.
  #lost = false;
  // Whether a press waits now: the engine set out less than ARRIVAL_MS ago and has not said where it stands.
  #open = false;
  #timer: unknown = null;
  #waiting: (() => void)[] = [];

  constructor(deps: ArrivalDeps) {
    this.#deps = deps;
  }

  // The engine is in `state`. Each press that waits goes on as soon as the
  // engine is on its way no longer, whatever it came to; the presses go on
  // in the order they were made, after whoever called this has returned.
  changed(state: SyncState["name"]): void {
    if (onItsWay(state)) {
      if (this.#running) return;
      this.#running = true;
      if (this.#lost) return;
      this.#open = true;
      this.#timer = this.#deps.setTimeout(() => {
        this.#timer = null;
        this.#close();
        this.#deps.over?.();
      }, ARRIVAL_MS);
      return;
    }
    this.#running = false;
    this.#lost = state === "backoff";
    this.#close();
  }

  // Whether a press made now would wait: the engine is on its way to hera,
  // has not been so for ARRIVAL_MS, and did not set out from a backoff.
  // While it is, hera is not heard and is not known to be out of reach
  // either, and a screen says neither (item/screenModel.ts).
  get open(): boolean {
    return this.#open;
  }

  // What a press made now waits for: null where it is taken at once, the
  // engine being live, known to be out of reach, hidden or unpaired, or on
  // its way for longer than ARRIVAL_MS; else a promise that ends when the
  // engine has said where it stands, or at the end of ARRIVAL_MS. It never
  // rejects, and says nothing of what the engine came to: whoever waited
  // asks the session that, as a press that did not wait does.
  wait(): Promise<void> | null {
    if (!this.#open) return null;
    return new Promise((go) => {
      this.#waiting.push(go);
    });
  }

  // The session ends: nothing waits on.
  end(): void {
    this.#close();
  }

  #close(): void {
    this.#open = false;
    if (this.#timer !== null) this.#deps.clearTimeout(this.#timer);
    this.#timer = null;
    const waiting = this.#waiting;
    this.#waiting = [];
    for (const go of waiting) go();
  }
}
