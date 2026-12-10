// Updates (the design, 9.3), each tab for itself (7.8): how a page learns
// that hera serves another bundle than its own, and when it reloads for it.
//
// Learning. Every sync and every health frame names the bundle hera serves
// (`health.web.bundle`), and the app hands it to `heard`. A bundle that is
// not the page's own makes the state `ready`, which the freshness line draws
// as `Update ready`, and has the service worker look for its successor, once
// for that bundle. The page's own bundle makes the state `current`, and a
// worker that waits is asked to take over, with no reload: this page already
// runs what hera serves, and the browser's other tabs learn of it by their
// controller.
//
// A takeover names its bundle. The page cannot tell whose bundle a waiting
// worker is of: every page has heard its own bundle after its first sync,
// and the worker of a bundle hera began to serve since may come to wait
// before this page hears of it, found by another window's look or by the
// browser's own. So the page asks by a bundle's name, and the worker takes
// over only where that bundle is its own (onMessage of sw/handlers.ts). The
// page asks only by the name of a bundle it has heard hera name, the one
// heard last, and at four places: when hera names the page's own bundle;
// when a worker comes to wait while the page's own bundle is the one heard
// last, so that a worker of that bundle takes over at once and does not
// wait for hera's next word (the fix wave's X7, part 4, which the residual
// round's E1 withdrew while the page could name no bundle, and W7 restored);
// in a tab's own test, by the bundle it would reload for; and at John's
// Reload. A worker of a newer bundle than the page has heard of is so never
// taken over without the tab's test of what it has to lose: asked by another
// bundle's name it waits on, and is the tab's moment when its bundle is
// heard. Before hera named any bundle the page asks no worker anything.
//
// Reloading by itself (John's ruling of 2026-12-03: "If there is a button
// under my cursor, there should never, ever, be any way in which the content
// under that cursor can change without me explicitly changing it"). A reload
// draws the page anew and may sort its list (J94), so a tab reloads by
// itself only while John cannot have a pointer on it (`unseen`): while the
// page is hidden, and for the moment after it was shown again or loaded,
// until his first input or a second at the most (app/unseen.ts). A page
// that he is at reloads for nothing by itself, whatever its route, the
// stream's root included, which until this ruling reloaded once under his
// eyes: it reads `Update ready`, and the reload is his one press, on that
// segment of the freshness line, in Settings or in Health.
//
// Or while he has left the page alone (J209, his choice of 2026-12-09): a
// page that is shown, and has had no input of his for two minutes, a
// pointer's move among them, counts as one he is not at, and `unseen` says
// so (app/unseen.ts, which says why and from when the time is counted).
// Until then a shown page reloaded for nothing by itself however long it
// stood, and a fix that was served never reached the tab he had in front.
// He was told the cost and chose it: a page he reads without touching it
// can be drawn anew under his eyes, once for a release. Everything else of
// a tab's own reload is as it is for a hidden one: what it has to lose,
// the browser's record, hera's own word just before, and the test's order.
//
// And only a tab that has nothing to lose reloads by itself, hidden or
// shown, whatever its route: no sheet is open, no hold is running and no
// write or pairing is on its way, no composer and no other field holds
// text, and the outbox is empty (`nothingToLose`). Such a tab makes its
// test, while its state is `ready`, at each of its moments. Three are the
// worker's: when a new worker comes to wait, when the controller changes
// (as it does for every tab once one of them let the waiting worker take
// over), and when a bundle is first heard while a worker already waits,
// since the worker's look for an update then finds nothing newer. A page
// without a service worker has none of them, and makes the same test once,
// when the bundle is first heard; so does a page whose registration failed
// (`registered` of the port). The others are the page's own, which the app
// tells (`moment`) whenever hera has just named its bundle: to the look
// that a page makes at hera's build list as it is hidden and every twenty
// seconds while it stays so, by which a tab whose hold has run out, or
// whose outbox has emptied, since it was put away reloads then; and to a
// sync, a frame or a look after the page was shown again or loaded, the
// look that it makes at its start among them, by which a page that a
// worker answered with its kept index of an earlier build is loaded anew
// at once; and to the look that a shown page makes once he has left it
// alone for the two minutes, while it reads that an update is ready, and
// every twenty seconds while he still leaves it. A test made while John is
// at the page ends at once, with nothing asked of the worker or of the
// record.
//
// At a moment of the page's own a tab reloads under the worker it has, and
// asks no worker to take over first, whether one waits or none has come:
// the worker it has answers a navigation with the network's index
// (sw/handlers.ts), which is the bundle heard, and the new page lets the
// worker of its own bundle take over when it hears hera name that bundle.
// The app tells such a moment only on hera's own word, just heard, so hera
// is there to give that index. A takeover can take seconds, and in Chromium
// as long as the old worker is kept from idling, which a hidden page's own
// looks do; and a phone's page is not to wait for an install that may never
// end while its app is put away.
//
// The test, in its order (the fix wave's X7). The tab asks whether John may
// have a pointer on the page, which is asked again after every wait and,
// LAST, in the same turn as the reload. It asks what it has to
// lose, and reads the browser's record: a tab that finds the bundle it
// heard already in it does not reload. At a worker's moment it asks a
// waiting worker to take over, by the name of the bundle heard, and waits
// for that. The port's wait
// ends after some seconds whatever the worker did, so where the worker still
// waits afterwards, the takeover having outlasted its wait or failed, or the
// worker being of another bundle than the one named, the tab makes NO load
// under it and writes no record: the line still reads `Update ready`, and
// the controller's change, when the worker does take over, is the tab's
// next moment. The takeover is the one step that can take seconds, and John
// may begin something in them, so a tab that waited for it asks again what
// it has to lose and stays where that is anything, its record unwritten.
// Only then is the record written, by a tab that is about to reload; and
// what the tab has to lose is asked once more, LAST, in every branch, so
// that only synchronous code stands between the last answer and the reload.
//
// The record is the browser's: one tab a browser reloads by itself for a
// bundle, also against a gateway whose index and whose health disagree,
// where each reload would find the same update ready. Two tabs with nothing
// to lose may both reload where both read the record before either wrote
// it, which is what 7.8 asks of each anyway; a second tab that reads it
// afterwards stays and reads `Update ready`. A page that wrote the record
// and was then kept from the reload, John having come back to it or begun
// something in that instant, is not held back by its own record at its
// next moment: it has not reloaded, so nothing can repeat.
//
// A worker that comes to wait is the tab's own moment, whatever was heard
// last, and while the state is `current` that moment's test reloads
// nothing. A worker of a newer bundle taken over at its coming would take
// every tab of the browser with no test of what any has to lose, and leave
// no worker waiting, so no moment, for the tab that hears of the bundle
// afterwards (the residual round's E1): the bundle's name in the takeover is
// what keeps the page from it.
//
// John's own Reload goes in any state and whatever the tab has to lose,
// with one question first for what memory alone holds and a reload would
// therefore drop (`reloadDrop`): a Positron draft, and the letter he chose
// on a personal item's kept letter sheet, which no store keeps either. The
// condition he typed on that sheet is in the store of drafts, and asks
// nothing by itself. While either is held the watch asks (`asking`),
// says which of the two it asks about (`asked`: the Positron draft where
// both are held), and goes on only at `confirm`. It asks a waiting worker
// to take over, by the name of the bundle heard last, waits for that,
// gives hera its time to answer where hera is not heard at that moment
// (`reached`), and reloads; `busy` is true from his tap or his confirmation until the page
// is told to reload, and a second tap does nothing meanwhile. His Reload
// neither reads nor writes the record.
//
// Whatever cannot be told reloads nothing by itself: a tab whose test, or
// whose record, could not be read or written stays, and the line still
// reads `Update ready`.
import { Cell } from "../observe";
import { isBundleId } from "../wire/ids";
import type { Route } from "./routes";

// The page's side of its service worker, as much as 9.3 uses.
// - registered: false once the page's registration is known to have failed,
//   and true until then: such a page has no worker, none is found by a look,
//   and neither moment comes to it.
// - update: has the browser look for a new worker (`registration.update()`).
// - waiting: whether a worker has installed and waits.
// - activateWaiting: asks the waiting worker to take over if it is of
//   `bundle`, which a worker of another bundle does not; resolves once it is
//   active, or is known never to be, or the port's own wait is over, and at
//   once when none waits. Whether it took over is `waiting`'s to say.
// - onWaiting: a new worker reached "installed" while another is active.
// - onControllerChange: another worker took the page over.
// Each of the last two returns what ends its subscription.
export interface WorkerPort {
  registered(): boolean;
  update(): Promise<void>;
  waiting(): boolean;
  activateWaiting(bundle: string): Promise<void>;
  onWaiting(listener: () => void): () => void;
  onControllerChange(listener: () => void): () => void;
}

// What a tab could lose by a reload, as the app reads it now.
// - route: the route in front.
// - overRoot: something stands over the route's root, an item or a side screen.
// - sheetOpen: a sheet is open.
// - holdRunning: an answer's undo hold is running, a write is on its way, or a pairing is under way.
// - composerHasText: a composer, a sheet or any other field of the page holds text, or a letter sheet's words are kept.
// - outboxEmpty: the outbox holds no entry.
export interface LoseInputs {
  route: Route["name"];
  overRoot: boolean;
  sheetOpen: boolean;
  holdRunning: boolean;
  composerHasText: boolean;
  outboxEmpty: boolean;
}

// Whether a tab has nothing to lose by a reload (9.3): each of the last
// four alone makes it false. Where the page stands does not: a reload keeps
// the route, which is the page's address, what stands over its root, which
// is the entry's state, and the list's place (keepListPlace of ports.ts),
// and a tab reloads by itself only while John cannot have a pointer on it,
// so what it draws anew is under no pointer. Until his ruling of 2026-12-03
// only the stream's root with nothing over it lost nothing, since a tab
// reloaded under his eyes then, and an item's page or a side screen drawn
// anew was a page that moved as he read it.
export function nothingToLose(p: LoseInputs): boolean {
  return !p.sheetOpen && !p.holdRunning && !p.composerHasText && p.outboxEmpty;
}

// What John's own Reload would drop that only memory holds, and so asks
// about first: a Positron draft, or the reply he began on a personal item's
// letter sheet by choosing its letter.
export type ReloadDrop = "positronDraft" | "replyBegun";

// Which question his Reload asks, the one place that decides it. `positron`:
// a Positron draft is held, and what a Positron item's letter sheet holds,
// its letter or its condition, is one; `letter`: a letter is chosen on a
// kept letter sheet, of any item, which no store keeps. The Positron draft's
// where both hold; null where neither does, and nothing is asked: a
// condition alone, typed on a personal item's letter sheet, is in the store
// of drafts and is no input here, since a reload loses nothing of it (the
// parity pass's Task 30).
export function reloadDrop(held: { positron: boolean; letter: boolean }): ReloadDrop | null {
  if (held.positron) return "positronDraft";
  return held.letter ? "replyBegun" : null;
}

// `current` while hera serves the page's own bundle, as far as the page has heard; `ready` while it serves another.
export type UpdateState = "current" | "ready";

// What the watch is handed.
// - ownBundle: the bundle id of the page's own build.
// - worker: the page's service worker; null where the page has none.
// - loses: what the tab could lose now.
// - drops: what is held in memory alone, which a reload would drop; null for nothing.
// - unseen: whether the page may be drawn anew under John now: it is
//   hidden, or was shown a moment ago and has had no input of his since, or
//   is shown and has had none for two minutes (app/unseen.ts). Only then
//   does a tab reload by itself.
// - reached: resolves once hera has answered the page just now, or once its
//   own wait for that is over, whichever is first: John's Reload awaits it,
//   so that a load is not made into the second or two in which hera is
//   being started again, where a page without a worker would be left on
//   the browser's own error. Nothing is waited for where none is handed.
// - reload: reloads the page.
// - reloadedFor: the browser's record of the bundle a tab last reloaded for by itself.
// - onFault: handed what a listener of a cell throws, and what a dep of a
//   tab's own test or a takeover rejects with, so that none stops a change
//   of the watch or its stop. Nothing is told when left out.
export interface UpdateDeps {
  ownBundle: string;
  worker: WorkerPort | null;
  loses: () => Promise<LoseInputs>;
  drops: () => ReloadDrop | null;
  unseen: () => boolean;
  reached?: () => Promise<void>;
  reload: () => void;
  reloadedFor: { get(): Promise<string | null>; set(bundle: string): Promise<void> };
  onFault?: (error: unknown) => void;
}

export class UpdateWatch {
  // Whether hera serves another bundle than the page's own. Only this watch sets it.
  readonly state: Cell<UpdateState> = new Cell<UpdateState>("current");
  // John's Reload would drop what only memory holds, and waits for his answer.
  readonly asking: Cell<boolean> = new Cell(false);
  // John's Reload is on its way: from his tap, or his confirmation, until the page is told to reload.
  readonly busy: Cell<boolean> = new Cell(false);

  readonly #deps: UpdateDeps;
  // The bundle hera named last, the page's own or another; null before any, and once the watch has stopped.
  #named: string | null = null;
  // What the question that stands asks about; null while none stands.
  #drop: ReloadDrop | null = null;
  // The bundle the worker was last asked to look for.
  #lookedFor: string | null = null;
  // The bundle the test of a page without a worker was last made for.
  #testedFor: string | null = null;
  // The bundle this page itself wrote the record for, and has not reloaded for since: such a record does not hold this page back.
  #recorded: string | null = null;
  // The takeovers that were asked for and have not resolved, each under the bundle it named.
  readonly #takingOver = new Map<string, Promise<void>>();
  // The tab's own tests, one after another in the order of their moments.
  #tail: Promise<void> = Promise.resolve();
  // The page has been told to reload: no test of the tab's own tells it again.
  #left = false;
  #stopped = false;
  // What ends the two subscriptions.
  readonly #ends: (() => void)[] = [];

  constructor(deps: UpdateDeps) {
    this.#deps = deps;
    const { worker } = deps;
    if (worker === null) return;
    // A worker's coming to wait and the controller's change are each the tab's own moment.
    const moment = (): void => {
      void this.#atAMoment();
    };
    // A worker that comes to wait while the page's own bundle is the one
    // heard last is asked at once to take over if it is of that bundle.
    const came = (): void => {
      if (this.#named === deps.ownBundle) void this.#takeOver(deps.ownBundle);
      moment();
    };
    this.#ends.push(worker.onWaiting(came), worker.onControllerChange(moment));
  }

  // The bundle hera serves, from each sync, each health frame and each look
  // of the page's own at the build's list (net/served.ts); null, or
  // what is no bundle id, changes nothing. It resolves once the test of a
  // page without a worker has been made, which a page whose registration
  // failed is too. With a worker nothing is waited for: what the worker's
  // look for an update finds comes by its moments, the test for a worker
  // that already waits is begun and not awaited, and a takeover of the
  // page's own bundle is followed by nothing.
  async heard(bundle: string | null): Promise<void> {
    if (this.#stopped || bundle === null || !isBundleId(bundle)) return;
    const { ownBundle, worker } = this.#deps;
    this.#named = bundle;
    if (bundle === ownBundle) {
      this.#set(this.state, "current");
      void this.#takeOver(ownBundle);
      return;
    }
    this.#set(this.state, "ready");
    if (worker === null || !worker.registered()) {
      // Once for a bundle, whatever the worker was asked while its registration was not yet known to have failed.
      if (this.#testedFor === bundle) return;
      this.#testedFor = bundle;
      await this.#atAMoment();
      return;
    }
    if (this.#lookedFor === bundle) return;
    this.#lookedFor = bundle;
    // A look that failed is dropped, whether it threw or rejected: the page
    // is offline, or hera is on its way up, and the state says what is known.
    void (async (): Promise<void> => worker.update())().catch(() => {});
    // The new worker already waits: the look finds nothing newer, and no moment would follow it.
    if (this.#waits()) void this.#atAMoment();
  }

  // A moment of the page's own, which the app tells (the head of this
  // file) when hera has just named the bundle it serves: to a hidden page's
  // look at its build list, or to a sync, a frame or a look of a page that
  // was shown again. The tab's test is made, with no worker asked to take
  // over first. The promise returned never rejects.
  moment(): Promise<void> {
    return this.#stopped ? Promise.resolve() : this.#atAMoment(true);
  }

  // John's Reload, in any state. While something is held that only memory
  // holds it asks, and nothing else happens until `confirm` or `cancel`;
  // else it goes. A tap while he is asked, or while a Reload is on its way,
  // does nothing.
  async reloadAsked(): Promise<void> {
    if (this.#stopped || this.busy.get() || this.asking.get()) return;
    const drop = this.#deps.drops();
    if (drop !== null) {
      // What is asked about is set before the cell, so that a listener of `asking` reads it.
      this.#drop = drop;
      this.#set(this.asking, true);
      return;
    }
    await this.#go();
  }

  // What the question that stands asks about, as it was at his tap; null while he is not asked.
  asked(): ReloadDrop | null {
    return this.asking.get() ? this.#drop : null;
  }

  // John's answer that what is held may go: the Reload goes on. Nothing
  // while he is not asked, as he is not once the watch has stopped.
  async confirm(): Promise<void> {
    if (!this.asking.get()) return;
    this.#set(this.asking, false);
    this.#drop = null;
    await this.#go();
  }

  // John's answer that it may not: nothing reloads.
  cancel(): void {
    this.#set(this.asking, false);
    this.#drop = null;
  }

  // Ends the two subscriptions, and the watch: nothing more is heard, no
  // reload on its way reloads, and no control waits.
  stop(): void {
    this.#stopped = true;
    this.#named = null;
    for (const end of this.#ends.splice(0)) {
      try {
        end();
      } catch (error) {
        this.#fault(error);
      }
    }
    this.#set(this.asking, false);
    this.#drop = null;
    this.#set(this.busy, false);
  }

  // John's Reload from his tap or his confirmation on: a waiting worker is
  // asked to take over, by the name of the bundle hera named last, and
  // awaited, then the page reloads, whatever the takeover came to: his
  // Reload, unlike the tab's own, loads also where the worker still waits
  // after the port's wait. Before hera named any bundle no worker is asked.
  // Between the two hera is given its time to answer (`reached`): the
  // gateway is started anew at every deploy, within a second or two, and a
  // load made into that gap finds no index but a worker's kept one.
  async #go(): Promise<void> {
    this.#set(this.busy, true);
    if (this.#named !== null) await this.#takeOver(this.#named);
    if (this.#stopped) return;
    await this.#reached();
    if (this.#stopped) return;
    this.#left = true;
    try {
      this.#deps.reload();
    } finally {
      this.#set(this.busy, false);
    }
  }

  // One of the moments a tab may reload by itself at: its test is made once
  // every test begun before it has ended. `own` for a moment of the page's
  // own, at which no takeover is asked for. The promise returned never rejects.
  #atAMoment(own = false): Promise<void> {
    const done = this.#tail.then(() => this.#testAndReload(own)).catch((error: unknown) => {
      this.#fault(error);
    });
    this.#tail = done;
    return done;
  }

  // The tab's own test, for the bundle heard last (the head of this file).
  // What a dep rejects with ends it, with nothing reloaded. Whether the tab
  // may still reload is asked again after each wait that is followed by a
  // write, a takeover or the reload.
  async #testAndReload(own: boolean): Promise<void> {
    const bundle = this.#other();
    if (bundle === null || !this.#mayReloadFor(bundle)) return;
    const { loses, reloadedFor, reload } = this.#deps;
    if (!nothingToLose(await loses())) return;
    if (((await reloadedFor.get()) === bundle && this.#recorded !== bundle) || !this.#mayReloadFor(bundle)) return;
    if (!own && this.#waits()) {
      await this.#takeOver(bundle);
      // The worker still waits: the takeover outlasted its wait, or failed,
      // or the worker is not of `bundle`. No load is made under it and no
      // record is written, so that the controller's change, when the worker
      // does take over, can still reload this tab.
      if (this.#waits() || !this.#mayReloadFor(bundle)) return;
      // The takeover took its time: what John began in it is not lost, and the browser's record is not spent on a tab that stays.
      if (!nothingToLose(await loses())) return;
      if (!this.#mayReloadFor(bundle)) return;
    }
    // The record is written only by a tab that is about to reload.
    await reloadedFor.set(bundle);
    this.#recorded = bundle;
    if (!this.#mayReloadFor(bundle)) return;
    // Asked last, in every branch: nothing but synchronous code stands between this answer and the reload.
    if (!nothingToLose(await loses())) return;
    if (!this.#mayReloadFor(bundle)) return;
    this.#left = true;
    reload();
  }

  // The bundle heard last that is not the page's own; null while the state
  // is `current`, and once the watch has stopped.
  #other(): string | null {
    return this.#named === this.#deps.ownBundle ? null : this.#named;
  }

  // Whether the tab may still reload by itself for `bundle`, which is not
  // the page's own: the page has not been told to reload, John's own Reload
  // is not on its way, `bundle` is still the one heard last, which it is
  // no more once the state is `current` again or the watch has stopped, and
  // the page may be drawn anew under John (`unseen`), which is so asked
  // before every step of the test and, last, in the turn of the reload: an
  // input of his while the test waits keeps the page he is at.
  #mayReloadFor(bundle: string): boolean {
    return !this.#left && !this.busy.get() && this.#named === bundle && this.#unseen();
  }

  // Whether the page may be drawn anew under John now. Where that could not be told it may not: nothing reloads by itself.
  #unseen(): boolean {
    try {
      return this.#deps.unseen();
    } catch (error) {
      this.#fault(error);
      return false;
    }
  }

  // Resolves once hera has answered, or the wait for it is over (`reached` of the deps). What it rejects with is handed on: his Reload goes all the same.
  async #reached(): Promise<void> {
    try {
      await this.#deps.reached?.();
    } catch (error) {
      this.#fault(error);
    }
  }

  // Whether a worker waits.
  #waits(): boolean {
    const { worker } = this.#deps;
    return worker !== null && worker.waiting();
  }

  // Asks a waiting worker to take over if it is of `bundle`, and resolves
  // once the port's wait for that is over, or at once where none waits. A
  // takeover on its way by that bundle's name is not asked for again; one
  // by another's does not stand in for it, since the worker that waits may
  // be of either. What it rejects with is handed to `onFault`: the promise
  // never rejects.
  #takeOver(bundle: string): Promise<void> {
    const onItsWay = this.#takingOver.get(bundle);
    if (onItsWay !== undefined) return onItsWay;
    const { worker } = this.#deps;
    if (worker === null || !this.#waits()) return Promise.resolve();
    const asked = (async (): Promise<void> => worker.activateWaiting(bundle))();
    const done = asked.catch((error: unknown) => {
      this.#fault(error);
    }).then(() => {
      this.#takingOver.delete(bundle);
    });
    this.#takingOver.set(bundle, done);
    return done;
  }

  // Sets a cell. What a listener throws is handed to `onFault`: the cell is
  // set all the same, and whoever set it goes on.
  #set<T>(cell: Cell<T>, value: T): void {
    try {
      cell.set(value);
    } catch (error) {
      this.#fault(error);
    }
  }

  // Hands `error` on. What `onFault` throws in turn has nowhere further to go.
  #fault(error: unknown): void {
    try {
      this.#deps.onFault?.(error);
    } catch {
      // Nothing is left to tell.
    }
  }
}
