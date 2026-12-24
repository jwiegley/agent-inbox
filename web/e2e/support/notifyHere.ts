// The notifications a loaded page raises by itself (J224;
// src/core/notifyHere.ts), in a test. The page raises them through its
// registration (`showNotification`) and reads them back from it
// (`getNotifications`), and neither headless engine of the suite keeps a
// notification: Playwright's Chromium refuses to show one whatever a test
// grants ("No notification permission has been granted for this origin",
// support/push.ts), and its WebKit has no notification service either. So
// in those two a context is given a spy (`spyNotifications`): in each of
// its pages, before any script of the page, the registration's two methods
// and the notifications' permission are the spy's, and what the page asked
// the browser to show is kept in the test's process, for the whole context,
// as a browser keeps its notifications for all its tabs: one of a tag takes
// the place of the one before it, `close()` takes it out, and a reload
// finds what stood. Nothing of the client's own code is changed: which row
// raises, what its card says and when it is closed are the page's.
//
// Firefox keeps the notifications a page raises, headless too, so there the
// test grants the permission to the context and reads the browser's own
// list (`realNotifications`): no method of the page is replaced.
//
// A press on a card is the worker's to answer (src/sw/push.ts, `onClick`).
// Chromium alone gives a test its context's workers: there the card the
// page raised is handed to the worker's own `notificationclick` listener
// (`press`), as support/push.ts hands it a push's card.
import type { BrowserContext, Page } from "@playwright/test";
import { readEnv } from "./env";

// A notification as the page raised it: its title, its body, its tag, its data, and the names of the options it was raised with, sorted.
export interface RaisedCard { title: string; body: string; tag: string; data: unknown; options: string[] }

// What a test reads of a context's notifications, and says of its permission.
export interface Notifications {
  // The notifications that stand now: the spy's oldest first; Firefox's own in no order of their raising, since it keys each by a hash of
  // the profile, the origin and the tag, a number, and lists them by it: the same two may stand the other way round in another run.
  cards(page: Page): Promise<RaisedCard[]>;
  // How often a page asked for the permission; null where the browser's own prompt is not the test's to count.
  prompts(): number | null;
  // How many notifications the pages raised so far, those since closed or replaced among them; null where the browser keeps no such count.
  raises(): number | null;
  // What the permission reads in every page loaded from now on, and what a prompt then comes to; a spy's alone.
  permit(state: "default" | "granted" | "denied"): Promise<void>;
}

// The names, on a page's `window`, of the binding the spy asks the test's process through and of what the permission reads.
const BINDING = "inboxE2eNotifyHere", PERMISSION = "inboxE2eNotifyPermission";

// In the page, before any script of it: the permission reads the spy's
// value, a prompt answers `granted` unless that value is `denied`, and the
// registration shows into, and lists from, the test's process.
function spy(names: { binding: string; permission: string }): void {
  const ask = (...args: string[]): Promise<unknown> => {
    const asked: unknown = Reflect.get(window, names.binding);
    if (typeof asked !== "function") return Promise.reject(new Error("the notification spy's binding is not there"));
    return Promise.resolve(Reflect.apply(asked, window, args));
  };
  if (Reflect.get(window, names.permission) === undefined) Reflect.set(window, names.permission, "default");
  if (!("Notification" in window)) Reflect.set(window, "Notification", function Notification(): void { /* the spy's own, for an engine that has none */ });
  const notification: unknown = Reflect.get(window, "Notification");
  if (typeof notification !== "function") throw new Error("the notification spy found no Notification to stand in");
  Object.defineProperty(notification, "permission", { configurable: true, get: (): unknown => Reflect.get(window, names.permission) });
  Reflect.set(notification, "requestPermission", (): Promise<string> => {
    const next = Reflect.get(window, names.permission) === "denied" ? "denied" : "granted";
    Reflect.set(window, names.permission, next);
    return ask("prompt", next).then(() => next);
  });
  if (!("ServiceWorkerRegistration" in window)) return;
  Object.defineProperty(ServiceWorkerRegistration.prototype, "showNotification", {
    configurable: true,
    value: (title: string, options: Record<string, unknown> = {}): Promise<void> => ask("show", JSON.stringify({ title, options })).then(() => undefined),
  });
  Object.defineProperty(ServiceWorkerRegistration.prototype, "getNotifications", {
    configurable: true,
    value: async (filter: { tag?: string } = {}): Promise<object[]> => {
      const listed: unknown = JSON.parse(String(await ask("list")));
      const cards: object[] = Array.isArray(listed) ? listed.filter((card): card is object => typeof card === "object" && card !== null) : [];
      return cards.filter((card) => filter.tag === undefined || filter.tag === "" || Reflect.get(card, "tag") === filter.tag)
        .map((card) => ({ ...card, close: (): void => { void ask("close", String(Reflect.get(card, "tag"))); } }));
    },
  });
}

// Every page of `context`, now and later, raises its notifications into the
// test's process (the head of this file). Called once for a context, before
// its first page.
export async function spyNotifications(context: BrowserContext): Promise<Notifications> {
  let standing: RaisedCard[] = [], prompts = 0, raises = 0;
  const permit = async (state: string): Promise<void> => {
    // A later init script's word is the last: every page loaded from now on reads this.
    await context.addInitScript(({ name, value }) => { Reflect.set(window, name, value); }, { name: PERMISSION, value: state });
  };
  await context.exposeBinding(BINDING, async (_source, act: unknown, arg: unknown): Promise<string | null> => {
    if (act === "prompt") {
      prompts += 1;
      await permit(String(arg));
      return null;
    }
    if (act === "show") {
      const asked: unknown = JSON.parse(String(arg));
      const read = (of: unknown, key: string): unknown => (typeof of === "object" && of !== null ? Reflect.get(of, key) : undefined);
      const options = read(asked, "options");
      const card: RaisedCard = { title: String(read(asked, "title")), body: String(read(options, "body") ?? ""), tag: String(read(options, "tag") ?? ""),
        data: read(options, "data") ?? null, options: typeof options === "object" && options !== null ? Object.keys(options).sort() : [] };
      standing = [...standing.filter((one) => card.tag === "" || one.tag !== card.tag), card];
      raises += 1;
      return null;
    }
    if (act === "list") return JSON.stringify(standing);
    if (act === "close") {
      standing = standing.filter((one) => one.tag !== arg);
      return null;
    }
    throw new Error("the notification spy was asked for " + String(act));
  });
  await context.addInitScript(spy, { binding: BINDING, permission: PERMISSION });
  return { cards: () => Promise.resolve(standing.map((card) => ({ ...card }))), prompts: () => prompts, raises: () => raises, permit };
}

// In the page: the notifications its registration lists, each by what a card is made of.
async function listed(): Promise<{ title: string; body: string; tag: string; data: unknown }[]> {
  const registration = await navigator.serviceWorker.getRegistration();
  if (registration === undefined) return [];
  return (await registration.getNotifications()).map((card) => ({ title: card.title, body: card.body, tag: card.tag, data: card.data as unknown }));
}

// The browser's own notifications, with the permission granted to `context`
// for the run's origin: Firefox, whose registration keeps what a page
// raised. The names of the options a card was raised with are not the
// browser's to say, so each card names the three the page raises with.
export async function realNotifications(context: BrowserContext): Promise<Notifications> {
  await context.grantPermissions(["notifications"], { origin: readEnv().origin });
  return {
    cards: async (page) => (await page.evaluate(listed)).map((card) => ({ ...card, options: ["body", "data", "tag"] })),
    prompts: () => null,
    raises: () => null,
    permit: () => Promise.reject(new Error("the browser's own permission is not a test's to change after it was granted")),
  };
}

// The context's notifications: the browser's own in Firefox, the spy's in the two engines that keep none.
export function notificationsOf(context: BrowserContext): Promise<Notifications> {
  return context.browser()?.browserType().name() === "firefox" ? realNotifications(context) : spyNotifications(context);
}

// In the worker: `card` is handed to a `notificationclick` event that is
// dispatched here, as support/push.ts hands one a push's card, and what the
// worker's listener gave the event to wait for is awaited.
async function click(card: { title: string; body: string; tag: string; data: unknown }): Promise<void> {
  const event = new Event("notificationclick"), awaited: unknown[] = [];
  Object.defineProperty(event, "notification", { value: { ...card, close: (): void => undefined } });
  Object.defineProperty(event, "waitUntil", { value: (promise: unknown): void => { awaited.push(promise); } });
  globalThis.dispatchEvent(event);
  await Promise.all(awaited);
}

// How long the context has to name its running worker.
const WORKER_WAIT_MS = 15_000;

// Chromium alone: John's press on `card`, given to the running worker of
// the run's origin in `context` as its `notificationclick`. It resolves
// once the worker's listener has done what it waits for: the card's path
// told to a window of the app, which it then brings forward.
export async function press(context: BrowserContext, page: Page, card: RaisedCard): Promise<void> {
  const script = readEnv().origin + "/sw.js", until = Date.now() + WORKER_WAIT_MS;
  for (;;) {
    const worker = context.serviceWorkers().find((one) => one.url() === script);
    if (worker !== undefined) {
      await worker.evaluate(click, { title: card.title, body: card.body, tag: card.tag, data: card.data });
      return;
    }
    if (Date.now() >= until) throw new Error("the context has no running worker of " + script);
    // A worker the browser stopped is woken by a message its listener takes for none of its own.
    await page.evaluate(async () => { (await navigator.serviceWorker.ready).active?.postMessage({ t: "e2e" }); });
    await new Promise((later) => { setTimeout(later, 100); });
  }
}

// The page reads as one he is not looking at though it is shown: its
// document says it has no focus, as where another window or another
// application is in front; and as one he looks at again. A headless engine
// gives every page the focus.
export async function lookAway(page: Page, away: boolean): Promise<void> {
  await page.evaluate((gone) => {
    if (gone) Object.defineProperty(document, "hasFocus", { configurable: true, value: (): boolean => false });
    else Reflect.deleteProperty(document, "hasFocus");
    // The window is told, as a window that loses or takes the focus is.
    window.dispatchEvent(new Event(gone ? "blur" : "focus"));
  }, away);
}
