// Web push in a test, with no real push service anywhere: the fixture
// fleet's fake push service (gateway/agent_inbox/devfleet/fakepush.py),
// which the global setup started on a free port of hera's loopback
// (readEnv().pushPort), issues subscriptions of its own on that port, takes
// what hera sends to them, opens it as the browser would and records it; a browser's `PushManager` is stubbed to subscribe there, since
// no headless engine reaches a push service; and, in Chromium, a push is
// handed to the page's worker as the browser would hand it one, the cards
// that the worker showed for it are read, and a card's tap is given to the
// worker's own click. The cards are the worker's own list of what it asked
// the browser to show, since the headless browser shows nothing (keepCards).
import type { BrowserContext, Page, Worker } from "@playwright/test";
import { readEnv } from "./env";
import { inbox } from "./gateway";
import type { Done } from "./gateway";

// A subscription as a browser's `PushSubscription` gives one: the endpoint on the fake, and the two keys in base64url.
export interface FakeSubscription { endpoint: string; p256dh: string; auth: string }

// One call that the fake took, as its record holds it: what it answered,
// the two headers as they came (null where absent), the payload it opened
// (null for a call with a problem) and the problem's word (null for none).
export interface PushCall { status: number; topic: string | null; urgency: string | null; payload: Record<string, unknown> | null; problem: string | null }

const PUSH: readonly string[] = ["dev-fleet", "push"];

// `dev-fleet push` with one of its flags, which must end with status 0: what it printed.
function fake(args: readonly string[]): string {
  const done: Done = inbox([...PUSH, ...args]);
  if (done.status !== 0) throw new Error("dev-fleet push " + args.join(" ") + " failed; it printed:\n" + done.stdout + done.stderr);
  return done.stdout;
}

function text(value: unknown, key: string): string {
  const held: unknown = typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
  if (typeof held !== "string") throw new Error("the fake push service gave no " + key);
  return held;
}

function textOrNull(value: unknown, key: string): string | null {
  const held: unknown = typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
  return typeof held === "string" ? held : null;
}

// A plain object's members by their names; null for anything else.
function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : null;
}

// A new subscription of the fake's (`dev-fleet push --new --port <the run's>`, one line of JSON), its endpoint on the
// port that the run's fake listens on: the fake keeps its private half, so that it opens what hera sends to it.
export function newFakeSubscription(): FakeSubscription {
  const made: unknown = JSON.parse(fake(["--new", "--port", String(readEnv().pushPort)]));
  return { endpoint: text(made, "endpoint"), p256dh: text(made, "p256dh"), auth: text(made, "auth") };
}

// What the fake answers from now on to a call it has no problem with, until it is told otherwise: 201 is what it
// answers before it is told anything, and a test that had it answer another status tells it 201 again at its end.
export function answerWith(status: 201 | 404 | 410 | 429): void {
  fake(["--answer", String(status)]);
}

// What the fake took so far, oldest first (`dev-fleet push --calls`, one line of JSON for each call). The record is
// the run's: every project's calls are in it, so a test reads what was added since it began.
export function pushCalls(): PushCall[] {
  return fake(["--calls"]).split("\n").filter((line) => line !== "").map((line) => {
    const call: unknown = JSON.parse(line);
    const status: unknown = typeof call === "object" && call !== null ? Reflect.get(call, "status") : undefined;
    if (typeof status !== "number") throw new Error("the fake push service recorded a call with no status: " + line);
    return {
      status, topic: textOrNull(call, "topic"), urgency: textOrNull(call, "urgency"),
      payload: record(typeof call === "object" && call !== null ? Reflect.get(call, "payload") : null), problem: textOrNull(call, "problem"),
    };
  });
}

// The name, on a page's `window`, of the binding that the stub asks the test's process through.
const BINDING = "inboxE2ePush";

// What the stub keeps in the test's process for a context: the subscription in force, with the server key it was made under.
interface Kept extends FakeSubscription { serverKey: string }

// In the page, before any script of it: the browser's push is the stub's.
// `PushManager.prototype.subscribe` asks the test's process for a new
// subscription of the fake's and resolves it as a `PushSubscription` reads:
// `endpoint`, `options.applicationServerKey` the key it was given, `getKey`,
// `toJSON` and `unsubscribe`. `getSubscription` resolves the one in force,
// which the test's process keeps, so that a reload finds it. And
// `Notification.permission` reads `granted`, as `requestPermission` and the
// manager's `permissionState` resolve. An engine that has no `PushManager`
// or no `Notification` at all is given a bare one of each to carry them.
function stub(binding: string): void {
  const ask = (...args: string[]): Promise<unknown> => {
    const asked: unknown = Reflect.get(window, binding);
    if (typeof asked !== "function") return Promise.reject(new Error("the push stub's binding is not there"));
    return Promise.resolve(Reflect.apply(asked, window, args));
  };
  const bytesOf = (base64url: string): ArrayBuffer => {
    const padded = base64url.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(base64url.length / 4) * 4, "=");
    const binary = atob(padded), bytes = new Uint8Array(binary.length);
    for (let at = 0; at < binary.length; at += 1) bytes[at] = binary.charCodeAt(at);
    return bytes.buffer;
  };
  const base64urlOf = (key: unknown): string => {
    if (typeof key === "string") return key;
    const bytes = key instanceof ArrayBuffer ? new Uint8Array(key) : ArrayBuffer.isView(key) ? new Uint8Array(key.buffer, key.byteOffset, key.byteLength) : new Uint8Array(0);
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  };
  const str = (kept: object, key: string): string => String(Reflect.get(kept, key));
  const made = (kept: unknown): object | null => {
    if (typeof kept !== "object" || kept === null) return null;
    const endpoint = str(kept, "endpoint"), p256dh = str(kept, "p256dh"), auth = str(kept, "auth"), serverKey = str(kept, "serverKey");
    return {
      endpoint,
      expirationTime: null,
      options: { userVisibleOnly: true, applicationServerKey: bytesOf(serverKey) },
      getKey: (name: string): ArrayBuffer | null => (name === "p256dh" ? bytesOf(p256dh) : name === "auth" ? bytesOf(auth) : null),
      toJSON: (): object => ({ endpoint, expirationTime: null, keys: { p256dh, auth } }),
      unsubscribe: async (): Promise<boolean> => (await ask("unsubscribe")) === true,
    };
  };
  if (!("PushManager" in window)) {
    const bare = function PushManager(): void { /* the stub's own, for an engine that has none */ };
    Reflect.set(window, "PushManager", bare);
    Object.defineProperty(ServiceWorkerRegistration.prototype, "pushManager", { configurable: true, get: (): unknown => Reflect.construct(bare, []) });
  }
  const manager: unknown = Reflect.get(Reflect.get(window, "PushManager") ?? {}, "prototype");
  if (typeof manager !== "object" || manager === null) throw new Error("the push stub found no PushManager to stand in");
  Reflect.set(manager, "subscribe", async (options?: { applicationServerKey?: unknown }): Promise<object | null> => made(await ask("subscribe", base64urlOf(options?.applicationServerKey))));
  Reflect.set(manager, "getSubscription", async (): Promise<object | null> => made(await ask("current")));
  Reflect.set(manager, "permissionState", (): Promise<string> => Promise.resolve("granted"));
  if (!("Notification" in window)) Reflect.set(window, "Notification", function Notification(): void { /* the stub's own */ });
  const notification: unknown = Reflect.get(window, "Notification");
  if (typeof notification !== "function") throw new Error("the push stub found no Notification to stand in");
  Object.defineProperty(notification, "permission", { configurable: true, get: (): string => "granted" });
  Reflect.set(notification, "requestPermission", (): Promise<string> => Promise.resolve("granted"));
}

// Every page of `context`, now and later, subscribes at the fake: an init
// script (stub, above) and one binding, through which the page asks this
// process for a subscription of the fake's, a new one from
// `newFakeSubscription()` for each call of `subscribe`, for the one in
// force, and to end it. The one in force is the context's: a reload, and
// another page of the context, find it. Called once for a context, before
// its first page.
export async function stubPush(context: BrowserContext): Promise<void> {
  let inForce: Kept | null = null;
  await context.exposeBinding(BINDING, (_source, act: unknown, serverKey: unknown): Kept | null | boolean => {
    if (act === "subscribe") {
      inForce = { ...newFakeSubscription(), serverKey: typeof serverKey === "string" ? serverKey : "" };
      return inForce;
    }
    if (act === "current") return inForce;
    if (act === "unsubscribe") {
      const had = inForce !== null;
      inForce = null;
      return had;
    }
    throw new Error("the push stub was asked for " + String(act));
  });
  await context.addInitScript(stub, BINDING);
}

// How long the browser has to name the page's registration to the tools, and a worker that was woken to run.
const REGISTRATION_WAIT_MS = 15_000;
const WORKER_POLL_MS = 100;

// The names, on the worker's global, of the list of the cards it showed and of the badge it last set.
const CARDS = "inboxE2eCards", BADGE = "inboxE2eBadge";

// A card that the worker showed and that still stands.
export interface ShownCard { title: string; body: string; tag: string; silent: boolean; requireInteraction: boolean; data: unknown }

// In the worker: its registration shows its cards into a list of the
// worker's own, and reads them from it, where the browser would show and
// list its notifications. Playwright's headless Chromium has no notification
// service: `showNotification` is refused there whatever a test grants ("No
// notification permission has been granted for this origin", measured with
// Playwright 1.64.1's build), and `getNotifications()` lists nothing. So the
// two are set on the registration itself, over its prototype's: a card is
// kept by what the worker asked the browser to show, title and options, one
// of a tag taking the place of the one before it as the browser has it, and
// `close()` takes it out. The app's badge is kept the same way, as the count
// the worker last set and 0 once it cleared it: in that browser a worker's
// own `setAppBadge` ends the worker ("Service worker restarted", measured
// with the same build), so a push that carries a badge would end the worker
// that took it. Nothing of the worker's own code is changed: the push's
// check, the card it makes of it and its click are the client's.
function keepCards(names: { cards: string; badge: string }): void {
  if (Reflect.get(globalThis, names.cards) !== undefined) return;
  const registration: unknown = Reflect.get(globalThis, "registration");
  if (!(registration instanceof ServiceWorkerRegistration)) throw new Error("this is no service worker");
  const kept: object[] = [];
  Reflect.set(globalThis, names.cards, kept);
  Reflect.set(globalThis, names.badge, null);
  const browser: unknown = Reflect.get(globalThis, "navigator");
  if (typeof browser === "object" && browser !== null && "setAppBadge" in browser) {
    Object.defineProperty(browser, "setAppBadge", { configurable: true, value: (count?: number): Promise<void> => { Reflect.set(globalThis, names.badge, count ?? null); return Promise.resolve(); } });
    Object.defineProperty(browser, "clearAppBadge", { configurable: true, value: (): Promise<void> => { Reflect.set(globalThis, names.badge, 0); return Promise.resolve(); } });
  }
  const tagOf = (card: object): unknown => Reflect.get(card, "tag");
  Object.defineProperty(registration, "showNotification", {
    configurable: true,
    value: (title: string, options: { body?: string; tag?: string; silent?: boolean | null; requireInteraction?: boolean; data?: unknown } = {}): Promise<void> => {
      const tag = options.tag ?? "";
      const card = {
        title, body: options.body ?? "", tag, silent: options.silent === true, requireInteraction: options.requireInteraction === true, data: options.data ?? null,
        close: (): void => {
          const at = kept.indexOf(card);
          if (at >= 0) kept.splice(at, 1);
        },
      };
      if (tag !== "") for (let at = kept.length - 1; at >= 0; at -= 1) if (tagOf(kept[at] ?? {}) === tag) kept.splice(at, 1);
      kept.push(card);
      return Promise.resolve();
    },
  });
  Object.defineProperty(registration, "getNotifications", {
    configurable: true,
    value: (filter: { tag?: string } = {}): Promise<object[]> => Promise.resolve(kept.filter((card) => filter.tag === undefined || filter.tag === "" || tagOf(card) === filter.tag)),
  });
}

// The running worker of the run's origin in `context` (Chromium alone gives
// a context its workers), with its cards kept (keepCards). A worker that the
// browser stopped is woken through `page`, by a message that the worker's
// own listener takes for none of its own, and awaited.
async function workerOf(context: BrowserContext, page: Page | null): Promise<Worker> {
  const script = readEnv().origin + "/sw.js";
  const until = Date.now() + REGISTRATION_WAIT_MS;
  for (;;) {
    const worker = context.serviceWorkers().find((one) => one.url() === script);
    if (worker !== undefined) {
      await worker.evaluate(keepCards, { cards: CARDS, badge: BADGE });
      return worker;
    }
    if (Date.now() >= until) throw new Error("the context has no running worker of " + script);
    if (page !== null) await page.evaluate(async () => { (await navigator.serviceWorker.ready).active?.postMessage({ t: "e2e" }); });
    await new Promise((later) => { setTimeout(later, WORKER_POLL_MS); });
  }
}

// Chromium alone: a push is handed to the page's worker, as the browser
// hands it one that a push service delivered, with `payload` as its text (an
// object as its JSON): a DevTools session names the registration whose scope
// is the origin's root, and delivers the message to it. The worker's cards
// are kept from before the push (keepCards). It resolves once the browser
// took the message: the card is shown a moment later, so a test polls `cards`.
export async function deliver(page: Page, payload: object | string): Promise<void> {
  const origin = new URL(page.url()).origin, context = page.context();
  await workerOf(context, page);
  const session = await context.newCDPSession(page);
  try {
    const named = new Promise<string>((found, failed) => {
      const late = setTimeout(() => { failed(new Error("the browser named no worker registration of " + origin + "/ within " + String(REGISTRATION_WAIT_MS) + " ms")); }, REGISTRATION_WAIT_MS);
      session.on("ServiceWorker.workerRegistrationUpdated", (event) => {
        const own = event.registrations.find((one) => one.scopeURL === origin + "/" && !one.isDeleted);
        if (own === undefined) return;
        clearTimeout(late);
        found(own.registrationId);
      });
    });
    await session.send("ServiceWorker.enable");
    await session.send("ServiceWorker.deliverPushMessage", { origin, registrationId: await named, data: typeof payload === "string" ? payload : JSON.stringify(payload) });
  } finally {
    await session.detach();
  }
}

// In the worker: the cards that stand, each by what a card is made of.
async function shown(): Promise<ShownCard[]> {
  const registration: unknown = Reflect.get(globalThis, "registration");
  if (!(registration instanceof ServiceWorkerRegistration)) throw new Error("this is no service worker");
  return (await registration.getNotifications()).map((card) => ({
    title: card.title, body: card.body, tag: card.tag, silent: card.silent === true, requireInteraction: card.requireInteraction, data: card.data,
  }));
}

// Chromium alone: the cards that the worker of the page's context showed and
// that stand now, oldest first: what its registration's `getNotifications()`
// gives, which is the worker's own list (keepCards).
export async function cards(page: Page): Promise<ShownCard[]> {
  return (await workerOf(page.context(), page)).evaluate(shown);
}

// Chromium alone: the app's badge as the worker of the page's context last
// set it for a push: the count, 0 once it cleared it, null while it has set none.
export async function workerBadge(page: Page): Promise<number | null> {
  const badge: unknown = await (await workerOf(page.context(), page)).evaluate((name) => Reflect.get(globalThis, name), BADGE);
  return typeof badge === "number" ? badge : null;
}

// In the worker: the card of the tag `tag` is handed to a `notificationclick`
// event that is dispatched here, and what the worker's listener gave the
// event to wait for is awaited. The event is a plain one that carries the
// card as its `notification` and a `waitUntil` that keeps the promises,
// which is all the listener asks of it: the browser's own NotificationEvent
// takes none but a notification of the browser's making, and its `waitUntil`
// refuses an event that the browser did not dispatch.
async function tap(tag: string): Promise<void> {
  const registration: unknown = Reflect.get(globalThis, "registration");
  if (!(registration instanceof ServiceWorkerRegistration)) throw new Error("this is no service worker");
  const [card] = await registration.getNotifications({ tag });
  if (card === undefined) throw new Error("no card of the tag " + tag + " stands");
  const event = new Event("notificationclick"), awaited: unknown[] = [];
  Object.defineProperty(event, "notification", { value: card });
  Object.defineProperty(event, "waitUntil", { value: (promise: unknown): void => { awaited.push(promise); } });
  globalThis.dispatchEvent(event);
  await Promise.all(awaited);
}

// Chromium alone: John's tap on the card of the tag `tag`, given to the
// worker of the run's origin in `context` as its `notificationclick`. It
// resolves once the worker's listener has done what it waits for: the path
// told to a window of the app, or a window asked for at it.
export async function tapCard(context: BrowserContext, tag: string): Promise<void> {
  await (await workerOf(context, context.pages()[0] ?? null)).evaluate(tap, tag);
}
