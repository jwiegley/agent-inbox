// Web push in the page (the design, 10.2; C7.10): whether push is on for
// this browser, and the three acts John has in Settings: turning it on,
// turning it off, and Send a test.
//
// The browser's own subscription says whether push is on for this browser;
// hera's row follows it. So an open of the page brings hera's row to what
// the browser holds, never the other way: a browser that lost or ended its
// subscription ends hera's row, and a browser that holds one has it
// registered. What the model asks of the browser it asks through a port,
// since core names nothing of the DOM (7.1); the browser's side is
// src/ports.ts.
//
// Where it is offered. On iOS only the Home Screen app may subscribe, so in
// a tab there the view is `needsInstall`; else a browser without a service
// worker, a push manager or notifications reads `unsupported`. In both,
// nothing is ever asked of the browser or of hera.
//
// And a browser whose push manager rejects the question of its subscription
// is one where web push cannot be had, whatever it names: a Firefox with no
// push service behind its manager answers so, with its own `AbortError`,
// `Error retrieving push subscription.` (seen 2026-12-04; the coordinator's
// ruling of that day). The view is `unsupported` from that answer on, for as
// long as the model stands, so that Settings draws no switch he cannot use
// (J141); nothing
// more is asked of the browser or of hera, and hera's row is left as it is,
// since what the browser holds is not known. Nothing is handed to `onFault`
// for it: nothing of the page's failed.
//
// What an open does, with `mine` the browser's subscription and `hers`
// hera's row, once `GET /v1/push` has answered:
// - mine none: hers, where there is a row, is removed. The view is `blocked`
//   while the permission is denied, else `off`.
// - mine made under the served key: it is put, at every open, and the view
//   is `on` with her host and state (C7.10: the same subscription put again
//   changes nothing at hera, "since a page puts its subscription at each
//   open"). Unless hers reads `expired` and is of mine's endpoint: its push
//   service said that subscription is gone, so it is made again, as below.
//   An expired row of another endpoint is not this browser's subscription,
//   which no push service has called gone, and mine is put.
// - mine made under another key, or under one the browser cannot name: the
//   key changed (10.2: "subscribes again at its next open"). While the
//   permission is granted the browser's is ended, a new one made under the
//   served key and put; else it is ended, hers removed where there is a row,
//   and the view is `off` or `blocked`.
//
// What a failed call means is read in one place, the answer flow's `call`,
// which this model is handed: it takes no client and catches no error of
// one. What a call came to is then one of five (`Reading`):
// - taken: hera's answer.
// - unreadable: hera answered 2xx in a form this build cannot read. For a
//   write that is hera having taken it, so the state is read again, with
//   what the browser holds, and no line of the model's own is shown; for the
//   read itself it is no answer.
// - refused: hera's own refusal, with its code, and its line as it stands.
//   Of the read, 409 `push_off` is the view `serverOff` with her line, and
//   any other is `unknown` with her line. Of a registration, the three of
//   C7.10 (`malformed`, `push_off`, `push_host_refused`) end the browser's
//   subscription again, with her line in `line` and the view `off`; any
//   other says nothing of the subscription, which is left for the next open
//   to register, under `unknown` with her line. Of a removal and of a test,
//   her line is `line`.
// - unheard: no answer of hera's, or one that something between the page and
//   hera composed: the view is `unknown` with the connection's line, and
//   nothing of the browser's is changed. A removal that was not heard leaves
//   the view `off`: the next open ends hera's row.
// - nothing: the call was never sent, the pairing ended, or hera says the
//   device is revoked, which is the one door's to act on and no refusal of
//   push: nothing changes, no line is shown, and no read follows.
//
// `line` is hera's line for the last act that she refused. A new act of
// John's clears it as it begins, and a registration hera takes clears it
// too, so that no refusal stands beside `on`. An open leaves it otherwise:
// the reason push went off is still read when Settings shows again.
//
// One act at a time: `busy` is true while an open or an act runs, and a
// call made meanwhile does nothing. A call of the port that rejects ends the
// act where it stands and is handed to `onFault`, but for the question of
// the browser's subscription, above and under `holds()` below; no method of
// the model rejects. Every cell is set guarded: what a listener throws is handed to
// `onFault` too, and stops nothing.
//
// What the browser holds (J238). Settings draws one choice of three, of
// which `Always, by web push` is this model's, and the page raises no
// notification of its own while this browser holds a subscription
// (core/notifyHere.ts; core/settings/notify.ts). Two things say it:
// - `holding`: whether the browser holds a subscription, as the model last
//   learned it: from each answer of the browser to the question, and from
//   each subscription it made or ended. Null until the first of these. An
//   open whose read of hera did not settle the view (`unknown`) asks the
//   browser all the same, where the model has not learned it yet, so that
//   Settings draws the choice that holds while hera is not heard.
// - `holds()`: the same, asked of the browser at that moment, for the page
//   that is about to raise a notification of its own, and for a page that
//   goes hidden (app/inboxApp.ts, `#listen`). It says no where push is not
//   offered here, and where hera said that web push is not set up on her
//   (`serverOff`): she sends nothing then, whatever the browser holds.
//
//   A browser that rejects THIS question is not thereby one where web push
//   cannot be had (CC-206; audit 51, finding 5). The question is asked
//   before every notification the page raises and at every hiding, far
//   oftener than an open's, and with no act of his behind it: one rejection
//   of the many, whatever made the browser answer so that once, would have
//   taken the choice of web push out of Settings until the page was loaded
//   again, with a subscription still held. So the
//   answer is no for that one question and nothing else changes: the view,
//   what the model has learned (`holding`) and whether push is offered stand
//   as they were, and the next question is asked of the browser as if this
//   one had not been. The page then raises that one notification of its
//   own, beside the card hera may send for the same item where the browser
//   does hold a subscription: a row said twice, once, is the lesser fault
//   beside a row said by nobody. Only an open's question, and the one of an
//   act that follows hera's answer, marks the browser as above.
import type { AnswerFlow, CallResult } from "./item/answerFlow";
import { deletePushSubscription, pushState, pushTest, putPushSubscription } from "./net/endpoints";
import { Cell } from "./observe";
import { toHex, utf8 } from "./wire/hex";
import type { PushState } from "./wire/push";
import { isHerasOwn } from "./wire/refusal";

// The browser's permission for notifications.
export type Permission = "default" | "granted" | "denied";

// The browser's own subscription. Each key is in base64url; `serverKey` is
// the key it was made under, null where the browser does not say.
export interface BrowserSubscription { endpoint: string; p256dh: string; auth: string; serverKey: string | null }

// What the model asks of the browser.
export interface PushPort {
  // A service worker, PushManager and Notification all exist.
  readonly supported: boolean;
  readonly ios: boolean;
  // An installed app's window.
  readonly standalone: boolean;
  permission(): Permission;
  requestPermission(): Promise<Permission>;
  current(): Promise<BrowserSubscription | null>;
  subscribe(serverKey: string): Promise<BrowserSubscription>;
  unsubscribe(): Promise<void>;
  // Closes the cards the browser shows for this page's pushes. The model
  // never asks it: the app does, where the page wiped a revoked device's
  // stores or committed a pairing that replaces them (app/inboxApp.ts).
  closeCards(): Promise<void>;
}

// What Settings draws of web push for this browser. `serverOff` carries
// hera's line; `on` her host and state as served; `unknown` the line of a
// read that did not settle it: the connection's, or hera's own refusal.
export type PushView = { name: "unsupported" } | { name: "needsInstall" } | { name: "serverOff"; line: string } | { name: "blocked" } | { name: "off" }
  | { name: "on"; host: string; state: string } | { name: "unknown"; line: string };

// What the model is handed.
// - call: the answer flow's `call`, through which the four calls go.
// - port: the browser.
// - offlineLine: the connection's line (C11.7), for a call that got no
//   answer that could be read.
// - onFault: handed what a call of the port rejects with, and what a
//   listener of a cell throws.
export interface PushDeps {
  call: AnswerFlow["call"];
  port: PushPort;
  offlineLine: () => string;
  onFault?: (error: unknown) => void;
}

// What a call came to, as the head of this file has it.
type Reading<R> = { is: "taken"; value: R } | { is: "unreadable" } | { is: "refused"; code: string; line: string } | { is: "unheard"; line: string }
  | { is: "nothing" };

// The views that carry nothing, one object each, so that a cell set to the same view tells nobody.
const UNSUPPORTED: PushView = { name: "unsupported" }, NEEDS_INSTALL: PushView = { name: "needsInstall" };
const BLOCKED: PushView = { name: "blocked" }, OFF: PushView = { name: "off" };

// hera's word that web push is not configured (C7.10).
const PUSH_OFF = "push_off";
// hera's refusals of a registration that say the subscription is not one it takes (C7.10).
const NOT_TAKEN: readonly string[] = ["malformed", PUSH_OFF, "push_host_refused"];
// hera's word that the device is revoked (C3.1): the sync engine's to act on, on any call.
const REVOKED = "device_revoked";
// The state of a row whose push service said that the subscription is gone (C7.10).
const EXPIRED = "expired";

// What hera says of an endpoint: the SHA-256 of the UTF-8 of the whole address, in lowercase hex (C7.10, Hosts).
async function endpointHash(endpoint: string): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", utf8(endpoint))));
}

export class PushModel {
  // What Settings draws. Only this model sets it. Before the first read it says `off`, or `blocked` while the permission is denied.
  readonly view: Cell<PushView>;
  // An open or an act runs.
  readonly busy: Cell<boolean> = new Cell(false);
  // hera's line for the last act that she refused; null once a new act begins, and once a registration is taken.
  readonly line: Cell<string | null> = new Cell<string | null>(null);
  // Whether the browser holds a subscription, as the model last learned it; null until it has.
  readonly holding: Cell<boolean | null> = new Cell<boolean | null>(null);

  readonly #deps: PushDeps;
  // Whether push is offered in this browser at all: false under `needsInstall` and `unsupported`, the browser's own
  // word and what its manager's rejection of the question made it (`#mine`).
  #offered: boolean;
  // The key hera last served; null before any.
  #key: string | null = null;

  constructor(deps: PushDeps) {
    this.#deps = deps;
    const { port } = deps;
    this.#offered = (!port.ios || port.standalone) && port.supported;
    this.view = new Cell(port.ios && !port.standalone ? NEEDS_INSTALL : !port.supported ? UNSUPPORTED : this.#idle());
  }

  // Brings hera's row to what the browser holds, as the head of this file
  // has it. The app calls it at each open of a paired page, and Settings
  // whenever it shows.
  async open(): Promise<void> {
    if (!this.#may()) return;
    await this.#run(() => this.#reconcile());
  }

  // Turns push on for this browser. It is called from the tap, and from
  // nowhere else: the permission is asked before anything is awaited, so
  // that the browser's prompt is the tap's own (10.2). Where hera said that
  // web push is not set up, nothing is asked. Denied reads `blocked`, a
  // prompt left open `off`. Granted, a subscription is made under hera's
  // key, which is read first where none is held, and registered.
  async turnOn(): Promise<void> {
    if (!this.#may() || this.view.get().name === "serverOff") return;
    let asked: Promise<Permission>;
    try {
      asked = this.#deps.port.requestPermission();
    } catch (error) {
      this.#fault(error);
      return;
    }
    await this.#run(async () => {
      this.#say(null);
      const permission = await asked;
      if (permission !== "granted") {
        this.#show(permission === "denied" ? BLOCKED : OFF);
        return;
      }
      if (this.#key === null) await this.#served();
      if (this.#key !== null) await this.#subscribe(this.#key);
    });
  }

  // Turns push off for this browser: the browser's subscription is ended,
  // and then hera's row. A removal that got no answer is made good by the
  // next open.
  async turnOff(): Promise<void> {
    if (!this.#may()) return;
    await this.#run(async () => {
      this.#say(null);
      await this.#unsubscribe();
      await this.#withdraw(true);
    });
  }

  // Asks hera for a test push. hera's refusal is `line`, as it stands; one she queued leaves none.
  async sendTest(): Promise<void> {
    if (!this.#may()) return;
    await this.#run(async () => {
      this.#say(null);
      const reading = this.#read(await this.#deps.call(() => pushTest()));
      if (reading.is === "refused") this.#say(reading.line);
      else if (reading.is === "unheard") this.#show({ name: "unknown", line: reading.line });
      else if (reading.is === "unreadable") await this.#look();
    });
  }

  // Whether this browser holds a subscription that hera may send to, asked
  // of the browser now, as the head of this file has it. It waits for no act
  // and changes nothing but what the model has learned (`holding`). It never
  // rejects: a question the browser rejects is answered no, for this one
  // question, and marks nothing, unlike an open's (`#mine`). So the page
  // that asked raises its notification, which may stand beside hera's card
  // where the browser holds a subscription after all: a possible double
  // beats silence. Nothing is handed to `onFault` for it, as for an open's.
  async holds(): Promise<boolean> {
    if (!this.#offered || this.view.get().name === "serverOff") return false;
    let mine: BrowserSubscription | null;
    try {
      mine = await this.#deps.port.current();
    } catch {
      return false;
    }
    this.#set(this.holding, mine !== null);
    return mine !== null;
  }

  // Whether an open or an act may begin: push is offered here, and none runs.
  #may(): boolean {
    return this.#offered && !this.busy.get();
  }

  // Runs one open or one act under `busy`. What it throws, a call of the
  // port that rejected, is handed to `onFault`, and the act ends there.
  async #run(act: () => Promise<void>): Promise<void> {
    this.#set(this.busy, true);
    try {
      await act();
    } catch (error) {
      this.#fault(error);
    } finally {
      this.#set(this.busy, false);
    }
  }

  // An open's work, as the head of this file has it.
  async #reconcile(): Promise<void> {
    const served = await this.#served();
    if (served === null) {
      // hera did not settle it: what the browser holds is asked all the same, where it is not known yet, for Settings' choice.
      if (this.view.get().name === "unknown" && this.holding.get() === null) await this.#mine();
      return;
    }
    const { port } = this.#deps, key = served.vapid_public_key, hers = served.subscription;
    const mine = await this.#mine();
    if (mine === undefined) return;
    if (mine === null) return this.#withdraw(hers !== null);
    // Mine is of use while it was made under the served key and is not the subscription hera's push service called gone.
    const gone = hers !== null && hers.state === EXPIRED && hers.endpoint_sha256 === await endpointHash(mine.endpoint);
    if (mine.serverKey === key && !gone) return this.#register(mine);
    await this.#unsubscribe();
    if (port.permission() === "granted") return this.#subscribe(key);
    return this.#withdraw(hers !== null);
  }

  // Reads `GET /v1/push`, and keeps the key it serves. Null for a read that
  // was not answered so, whose view is then set as the head of this file has
  // it, but for one that came to nothing.
  async #served(): Promise<PushState | null> {
    const reading = this.#read(await this.#deps.call(() => pushState()));
    if (reading.is === "taken") {
      this.#key = reading.value.vapid_public_key;
      return reading.value;
    }
    if (reading.is === "refused") this.#show(reading.code === PUSH_OFF ? { name: "serverOff", line: reading.line } : { name: "unknown", line: reading.line });
    else if (reading.is === "unheard") this.#show({ name: "unknown", line: reading.line });
    else if (reading.is === "unreadable") this.#show({ name: "unknown", line: this.#deps.offlineLine() });
    return null;
  }

  // The browser's subscription, null where it holds none, as an open or an
  // act asks it. Undefined where the browser rejects the question: web push
  // cannot be had there, as the head of this file has it, so push is offered
  // no more, the view is `unsupported`, and nothing is told as a fault.
  // `holds` asks the browser by itself and marks nothing.
  async #mine(): Promise<BrowserSubscription | null | undefined> {
    let mine: BrowserSubscription | null;
    try {
      mine = await this.#deps.port.current();
    } catch {
      this.#offered = false;
      this.#set(this.holding, false);
      this.#show(UNSUPPORTED);
      return undefined;
    }
    this.#set(this.holding, mine !== null);
    return mine;
  }

  // Ends the browser's subscription, which it holds no more from then on.
  async #unsubscribe(): Promise<void> {
    await this.#deps.port.unsubscribe();
    this.#set(this.holding, false);
  }

  // Says what stands after a write hera took in a form that could not be
  // read: her state read again, with what the browser holds, and nothing
  // written. A browser's subscription of which hera holds no row reads
  // `unknown`, as one whose registration was not heard: the next open
  // registers it.
  async #look(): Promise<void> {
    const served = await this.#served();
    if (served === null) return;
    const mine = await this.#mine(), hers = served.subscription;
    if (mine === undefined) return;
    if (mine === null) this.#show(this.#idle());
    else if (hers === null) this.#show({ name: "unknown", line: this.#deps.offlineLine() });
    else this.#show({ name: "on", host: hers.host, state: hers.state });
  }

  // Has the browser make a subscription under `key`, and registers it. A
  // browser that makes none holds none: the view says so, and why is handed
  // to `onFault`.
  async #subscribe(key: string): Promise<void> {
    let mine: BrowserSubscription;
    try {
      mine = await this.#deps.port.subscribe(key);
    } catch (error) {
      this.#fault(error);
      this.#set(this.holding, false);
      this.#show(this.#idle());
      return;
    }
    this.#set(this.holding, true);
    await this.#register(mine);
  }

  // Puts the browser's subscription `mine`, the three values of it that
  // C7.10 names and no other, and sets the view by what the call came to, as
  // the head of this file has it. A registration hera took leaves no line of
  // an earlier refusal standing beside `on`. An answer that names no
  // subscription is none this build can read.
  async #register(mine: BrowserSubscription): Promise<void> {
    const reading = this.#read(await this.#deps.call(() => putPushSubscription({ endpoint: mine.endpoint, p256dh: mine.p256dh, auth: mine.auth })));
    switch (reading.is) {
      case "taken": {
        const { vapid_public_key: key, subscription: hers } = reading.value;
        if (hers === null) return this.#look();
        this.#key = key;
        this.#say(null);
        this.#show({ name: "on", host: hers.host, state: hers.state });
        return;
      }
      case "unreadable":
        return this.#look();
      case "unheard":
        this.#show({ name: "unknown", line: reading.line });
        return;
      case "refused":
        if (!NOT_TAKEN.includes(reading.code)) {
          this.#show({ name: "unknown", line: reading.line });
          return;
        }
        this.#say(reading.line);
        await this.#unsubscribe();
        this.#show(this.#idle());
        return;
      case "nothing":
        return;
    }
  }

  // The browser holds no subscription: the view says so, and hera's row,
  // where `hers` says there may be one, is removed. hera's own refusal of
  // the removal is `line`; one that was not heard is left to the next open.
  async #withdraw(hers: boolean): Promise<void> {
    this.#show(this.#idle());
    if (!hers) return;
    const reading = this.#read(await this.#deps.call(() => deletePushSubscription()));
    if (reading.is === "refused") this.#say(reading.line);
    else if (reading.is === "unreadable") await this.#look();
  }

  // What `reply` came to, as the head of this file has it.
  #read<R>(reply: CallResult<R>): Reading<R> {
    switch (reply.type) {
      case "accepted":
        return { is: "taken", value: reply.value };
      case "unreadable":
        return { is: "unreadable" };
      case "lost":
        return { is: "unheard", line: this.#deps.offlineLine() };
      case "refused": {
        const { code, reason } = reply.refusal.error;
        if (!isHerasOwn(reply.refusal)) return { is: "unheard", line: this.#deps.offlineLine() };
        return code === REVOKED ? { is: "nothing" } : { is: "refused", code, line: reason };
      }
      default:
        return { is: "nothing" };
    }
  }

  // The view of a browser that holds no subscription.
  #idle(): PushView {
    return this.#deps.port.permission() === "denied" ? BLOCKED : OFF;
  }

  #show(view: PushView): void {
    this.#set(this.view, view);
  }

  #say(line: string | null): void {
    this.#set(this.line, line);
  }

  // Sets a cell. What a listener throws is handed to `onFault`: whoever changed the model goes on.
  #set<T>(cell: Cell<T>, value: T): void {
    try {
      cell.set(value);
    } catch (error) {
      this.#fault(error);
    }
  }

  // Hands `error` to `onFault`. What that throws in turn has nowhere further to go.
  #fault(error: unknown): void {
    try {
      this.#deps.onFault?.(error);
    } catch {
      // Nothing is left to tell.
    }
  }
}
