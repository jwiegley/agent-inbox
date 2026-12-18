// This browser's notifications, in Settings: one choice of three (J238).
// John's word of 2026-12-17, of the two checkboxes that stood there, `Web
// push on this device` and `Notify here while this page is open`: "It
// sounds like it should either be neither selected or one selected, but
// never both. If that's the case, why isn't it just a drop-down with 3
// options?" Both on gave nothing he wants: two senders for one item, the
// page's own notification and hera's card under the same tag, and a row
// that showed its own card and was counted in hera's summary card besides.
// So the two are one setting, `Notifications`, of three choices, drawn as
// radio options and not as a drop-down, so that each choice and the line
// that says what it means stay in sight. Each option is a button of the
// page that says it is one choice of a group (ui/settings/Notifications.tsx),
// and no radio of the browser's own, of which Tab would reach one in three
// (KM.5, D.13: Tab reaches every control). So the choice that holds can be
// pressed again, and is carried out again, which changes nothing that
// holds and, in a browser that was left with both on, makes it one:
//
// - `Off`.
// - `While an Inbox tab is open`: the page's own (core/notifyHere.ts), the
//   stored boolean `notify_here` of this browser's settings.
// - `Always, by web push`: the subscription this browser holds and hera
//   sends to (core/push.ts), with `Send a test` under it while it is the
//   one chosen.
//
// Nothing new is kept: the choice drawn is read from the two models, and a
// press is their own acts, in an order.
//
// The choice drawn (`notifyChosen`). `Always` while the browser holds a
// subscription, as the push model says it: its view `on`, or `unknown`,
// hera not heard, with a subscription the browser was found to hold. Else
// `While open` where the page raises its own, the switch on and the
// permission granted. Else `Off`. So a browser that was left with both on
// reads `Always`, and is what it reads: its pages raise none of their own
// while it holds the subscription (notifyHere.ts, "Never both"), and
// nothing is written for it until he chooses.
//
// What is offered (`notifyDrawn`). Only what this browser can do: the
// choice of the page's own is drawn where its model does not read
// `unsupported`, and the choice of web push where its model reads `off`,
// `on`, `blocked` or `unknown`. `Off` is drawn with either. Each model says
// it for itself, and nothing here asks what the browser or the device is.
// So on iOS and iPadOS, where a page in the background is suspended and the
// model of the page's own reads `unsupported` (core/notifyHere.ts; CC-206),
// `While an Inbox tab is open` is never drawn and takes no press, in the
// Home Screen app and in a Safari tab alike; a browser there whose
// `notify_here` was left on reads `Off`, or `Always` where it holds a
// subscription, and nothing is written or ended for it.
// Where web push needs the installed app, the line that says so stands in
// its choice's place (the design, 10.2); where hera has no push key, her
// line and what sets it up do (J141: no control he cannot use). And where
// neither choice can be offered and no such line stands, one line says
// that this browser cannot show the Inbox's notifications, where nothing
// was drawn before and he was left to guess. A page with neither model, no
// pairing in force, draws nothing.
//
// The choice of web push cannot be pressed while hera has not said whether
// push can be turned on (`unknown`), as its checkbox could not; it is drawn
// all the same, chosen where the browser holds a subscription. Every choice
// waits while the push model is busy and while a press is being carried out.
//
// The block's one line: hera's own for the last act she refused, whenever
// the push model has one; else the line of a read that did not settle its
// view; else, where the browser refuses the permission, the line that says
// where the permission is, of notifications, or of web push where that is
// the one choice offered.
//
// The line under `Always, by web push` says one thing more in a browser
// that is offered the page's own (CC-206): that an Inbox tab which is open
// stays connected to hera in the background for its count, which is what a
// hidden page does under that choice (`listensHidden`). Where the page's
// own is not offered, as on iOS, no page listens and the line says nothing
// of it.
//
// A hidden page (`listensHidden`; app/inboxApp.ts, `#listen`). It follows
// hera's stream while either choice but `Off` holds, in a browser that is
// offered the page's own: under `While an Inbox tab is open` for its
// notifications and its count, as it did; and under `Always`, where the
// browser says as the page goes hidden that it holds a subscription, for
// the count on its title and its icon alone (CC-204), raising nothing,
// since the page's own switch is off or, in a browser left with both on,
// the cards are hera's ("Never both"). Under `Off` nothing listens.
//
// A press (`NotifyChooser.choose`). It is called from the press itself, and
// the browser's permission, where the choice needs it, is asked before
// anything is awaited, by the model whose question it is, so that the
// browser's prompt is the press's own:
//
// - `Always`: web push is turned on (`PushModel.turnOn`).
// - `While open`: the page's own are turned on (`HereNotifier.turnOn`); and
//   only once they are on, the permission granted and the switch kept, is
//   the browser's subscription ended (`PushModel.turnOff`). A permission
//   that is denied, and a prompt left open, end nothing.
// - `Off`: the page's own are turned off, and then the subscription ended.
//
// The subscription is ended only where the browser holds one or may: the
// push model reads `on` or `unknown`, or the browser, asked at the press,
// says that it holds one (`PushModel.holds`), which it may though this
// page's model reads `off`: another tab of the browser made it since, or
// the model has not read the browser yet. hera is asked to remove no row
// for a browser that holds none.
//
// Never both: whatever the press came to, where the browser holds a
// subscription once it is over, the page's own are turned off. So
// `Always`, taken, sets `notify_here` false; a subscription the browser
// refused to end leaves web push the one that is on; and a choice that
// fails leaves each model at what holds, which is what is drawn: a denied
// permission reads `Off` with the line that says where the permission is,
// and a subscription hera refused reads what stood before, with her line.
//
// One press at a time: `busy` is true while one is carried out, and a press
// made meanwhile, or while the push model is busy, does nothing. `choose`
// never rejects: what an act throws is handed to `onFault`.
import * as L from "../lines";
import type { HereView } from "../notifyHere";
import { Cell } from "../observe";
import type { PushView } from "../push";

// The three choices, in the order they are drawn.
export type NotifyChoice = "off" | "open" | "always";

// What is read of the push model for the drawing: its view, hera's line for the last act she refused, whether an open or an act of it runs, and
// whether the browser holds a subscription as the model last learned it.
export interface PushShown { view: PushView; line: string | null; busy: boolean; holding: boolean | null }

// A choice as it is drawn: its words; the line under it, null for `Off`; whether it is the one chosen; whether it takes no press now; and whether
// that is only because it waits, on a press being carried out or on the push model, where a choice that is out of reach for a reason of its own does not.
export interface NotifyOption { choice: NotifyChoice; label: string; says: string | null; chosen: boolean; disabled: boolean; waits: boolean }

// What the block draws of the two models.
// - push, here: each model's view by its name, which the block says of itself; null without that model.
// - chosen: the choice that holds; null where no choice is drawn.
// - options: the choices this browser is offered, `Off` first; none where it can be offered neither.
// - busy: a press is being carried out, or the push model is busy: every choice waits.
// - state: this browser's subscription, hera's host and state as served, under the choice of web push while it is on.
// - test: `Send a test`, there too, with whether it waits on the model.
// - install: the line in the place of web push's choice where push needs the installed app.
// - none: the line in the choices' place where this browser can show no notification of the Inbox's.
// - line: the block's one line.
export interface NotifyDrawn {
  push: PushView["name"] | null;
  here: HereView | null;
  chosen: NotifyChoice | null;
  options: NotifyOption[];
  busy: boolean;
  state: string | null;
  test: { busy: boolean } | null;
  install: string | null;
  none: string | null;
  line: string | null;
}

// The views of the push model under which its choice is drawn.
const PUSH_OFFERED: readonly PushView["name"][] = ["off", "on", "blocked", "unknown"];

// Whether the browser holds a subscription, as the push model says it: on, or hera not heard with a subscription the browser was found to hold.
function pushHolds(push: PushShown | null): boolean {
  return push !== null && (push.view.name === "on" || (push.view.name === "unknown" && push.holding === true));
}

// Whether a hidden page follows hera's stream, as the head of this file has it. `here` is the view of the page's own, null in a page
// without that model; `pushed` is the browser's word, asked as the page went hidden, that it holds a subscription hera may send to
// (`PushModel.holds`). It listens while the page's own are on, and for its count alone where the browser holds a subscription; never
// where the page's own cannot be offered, which is where a page in the background does not run on.
export function listensHidden(here: HereView | null, pushed: boolean): boolean {
  return here !== null && here !== "unsupported" && (here === "on" || pushed);
}

// The choice that holds, as the head of this file has it: web push wherever the browser holds a subscription, whatever the page's own switch says.
export function notifyChosen(push: PushShown | null, here: HereView | null): NotifyChoice {
  return pushHolds(push) ? "always" : here === "on" ? "open" : "off";
}

// The block of the two models, each null where the page has none, with whether a press is being carried out (`choosing`); null where it has neither.
export function notifyDrawn(push: PushShown | null, here: HereView | null, choosing: boolean): NotifyDrawn | null {
  if (push === null && here === null) return null;
  const view = push === null ? null : push.view;
  const busy = choosing || (push !== null && push.busy);
  const always = view !== null && PUSH_OFFERED.includes(view.name), open = here !== null && here !== "unsupported";
  const chosen = always || open ? notifyChosen(push, here) : null;
  const option = (choice: NotifyChoice, label: string, says: string | null, held: boolean): NotifyOption => ({ choice, label, says, chosen: choice === chosen, disabled: held || busy,
    waits: busy && !held });
  const options: NotifyOption[] = [];
  if (chosen !== null) options.push(option("off", L.off, null, false));
  if (open) options.push(option("open", L.notifyWhileOpen, L.notifyWhileOpenSays, false));
  // In a browser that is offered the page's own, a hidden tab listens under this choice too, for its count: its line says so.
  if (always) options.push(option("always", L.notifyAlways, open ? L.notifyAlwaysSays + " " + L.notifyAlwaysTabSays : L.notifyAlwaysSays, view !== null && view.name === "unknown"));
  const install = view !== null && view.name === "needsInstall" ? L.installToTurnPushOn : null;
  const serverOff = view !== null && view.name === "serverOff";
  return {
    push: view === null ? null : view.name, here, chosen, options, busy,
    state: view !== null && view.name === "on" ? L.pushSubscription(view.host, view.state) : null,
    test: view !== null && view.name === "on" ? { busy } : null,
    install,
    none: chosen === null && install === null && !serverOff ? L.noNotificationsHere : null,
    line: lineOf(push, here, open),
  };
}

// The block's one line, as the head of this file has it. `open` says whether the choice of the page's own is drawn.
function lineOf(push: PushShown | null, here: HereView | null, open: boolean): string | null {
  const view = push === null ? null : push.view;
  if (push !== null && view !== null) {
    if (view.name === "serverOff") return (push.line ?? view.line) + " " + L.webPushSetUp;
    if (PUSH_OFFERED.includes(view.name) && push.line !== null) return push.line;
    if (view.name === "unknown") return view.line;
  }
  if (here === "blocked") return L.notificationsBlocked;
  if (view !== null && view.name === "blocked") return open ? L.notificationsBlocked : L.webPushBlocked;
  return null;
}

// What the chooser asks of the push model (PushModel of core/push.ts).
export interface PushHand {
  readonly view: Cell<PushView>;
  readonly busy: Cell<boolean>;
  readonly holding: Cell<boolean | null>;
  holds(): Promise<boolean>;
  turnOn(): Promise<void>;
  turnOff(): Promise<void>;
}

// What it asks of the model of the page's own notifications (HereNotifier of core/notifyHere.ts).
export interface HereHand {
  readonly view: Cell<HereView>;
  turnOn(): Promise<void>;
  turnOff(): Promise<void>;
}

// What the chooser is handed: the two models, each null where the page has none, and `onFault`, handed what an act of one throws and what a
// listener of `busy` throws.
export interface NotifyChooserDeps {
  push: PushHand | null;
  here: HereHand | null;
  onFault?: (error: unknown) => void;
}

export class NotifyChooser {
  // A press is being carried out.
  readonly busy = new Cell<boolean>(false);

  readonly #deps: NotifyChooserDeps;

  constructor(deps: NotifyChooserDeps) {
    this.#deps = deps;
  }

  // A press on `choice`, as the head of this file has it. It is called from
  // the press, and from nowhere else: the model whose permission the choice
  // needs is called before anything is awaited. A choice that is not
  // offered, and a press while another is carried out or the push model is
  // busy, does nothing.
  async choose(choice: NotifyChoice): Promise<void> {
    const { push, here } = this.#deps;
    if (this.busy.get() || (push !== null && push.busy.get()) || !this.#offered(choice)) return;
    this.#setBusy(true);
    try {
      if (choice === "always") {
        if (push !== null) await push.turnOn();
      } else if (choice === "open") {
        if (here !== null) await here.turnOn();
        // Only once the page's own are on is web push given up: a permission that is denied ends nothing.
        if (here !== null && here.view.get() === "on") await this.#endPush();
      } else {
        if (here !== null) await here.turnOff();
        await this.#endPush();
      }
      // Never both: where the browser holds a subscription after all, the page's own are off.
      if (push !== null && push.holding.get() === true && here !== null && here.view.get() === "on") await here.turnOff();
    } catch (error) {
      this.#fault(error);
    } finally {
      this.#setBusy(false);
    }
  }

  // Whether `choice` is one this browser is offered now, and can be pressed: the rule of the drawing.
  #offered(choice: NotifyChoice): boolean {
    const { push, here } = this.#deps;
    const view = push === null ? null : push.view.get().name;
    const always = view !== null && PUSH_OFFERED.includes(view), open = here !== null && here.view.get() !== "unsupported";
    return choice === "always" ? always && view !== "unknown" : choice === "open" ? open : always || open;
  }

  // Ends the browser's subscription where it holds one or may, as the head of this file has it: the push model reads `on` or `unknown`, or the
  // browser says now that it holds one.
  async #endPush(): Promise<void> {
    const { push } = this.#deps;
    if (push === null) return;
    const view = push.view.get().name;
    if (view === "on" || view === "unknown" || await push.holds()) await push.turnOff();
  }

  // Sets `busy`. What a listener throws is handed on, and the press goes on.
  #setBusy(busy: boolean): void {
    try {
      this.busy.set(busy);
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
