// The browser's side of core's ports (core/ports.ts): what core takes as an
// argument because it names nothing of the DOM (the design, 7.1). main.tsx
// hands these to the app, and a screen copies a text through copyText. And
// the worker's registration and the listening for John's input, which
// main.tsx starts, here so that a test can run them without a browser; and
// whether the window is an installed app's, which Settings asks. And the
// browser's side of updates, of web push and of the app badge (the design,
// 9.3 and 10.2): the page's service worker as the watch of updates takes it,
// over the registration the page's start made and kept; the browser's push
// as the model of push takes it; the badge; and what the page hears of its
// worker, which the root listens for. This is the one file outside src/ui
// that asks the browser's navigator for a port.
import type { WorkerPort } from "./core/app/update";
import { CHANNEL_NAME } from "./core/ports";
import type { ChannelPort, LockPort } from "./core/ports";
import { BY_PAGE } from "./core/notifyHere";
import type { HerePort } from "./core/notifyHere";
import type { BrowserSubscription, Permission, PushPort } from "./core/push";
import { fromBase64Url, toBase64Url } from "./core/wire/hex";
import type { JsonValue } from "./core/wire/json";

// The Web Locks of the page's origin, which every tab and window of the
// browser shares (the design, 7.8), as a LockPort. A lock that is not free,
// which the browser hands its callback as null, is `held(false)`. The
// request settles as the browser's does: once the callback's promise has
// settled and the lock is let go.
//
// Where the browser has no Web Locks, every request is granted at once: each
// tab is then on its own, as it was before the locks. Every browser the
// design supports has them (7.8 takes them as a browser fact), so this is a
// known limit and no mode of the page: two tabs that both tap there replace
// each other's pending key, and the commit promotes only the key of the
// device hera answered (store/db.ts), so one attempt ends unpaired and no
// wrong key is kept.
export function browserLocks(manager: Pick<LockManager, "request"> | undefined = navigator.locks): LockPort {
  if (manager === undefined) return { request: (_name, _options, held) => held(true) };
  return {
    request: async <T>(name: string, options: { mode: "exclusive" | "shared"; ifAvailable?: boolean }, held: (granted: boolean) => Promise<T>): Promise<T> => {
      // What the callback gave, kept as it is: the browser's own promise would give it back as another type.
      const kept: { result: Promise<T> | null } = { result: null };
      await manager.request(name, options, (lock) => {
        const result = held(lock !== null);
        kept.result = result;
        // The lock is let go when the callback's promise settles, either way.
        return result.then(() => undefined, () => undefined);
      });
      if (kept.result === null) throw new Error("the browser's locks never called back");
      return kept.result;
    },
  };
}

// Whether `value`, as another tab posted it, is JSON: null, a boolean, a
// number, a string, an array or a plain object of those, at every depth. One
// walk by a list and not by recursion, so that a value nested deeper than
// the stack is read like any other. A tab of this build posts nothing else;
// what a tab of another build posts is the browser's copy of any value at
// all, a date or a map among them, and such a message is told to no one.
function isJson(value: unknown): value is JsonValue {
  const pending: unknown[] = [value];
  while (pending.length > 0) {
    const next = pending.pop();
    if (next === null || typeof next === "boolean" || typeof next === "number" || typeof next === "string") continue;
    if (Array.isArray(next)) {
      for (const member of next) pending.push(member);
      continue;
    }
    if (typeof next !== "object") return false;
    const made: unknown = Object.getPrototypeOf(next);
    if (made !== Object.prototype && made !== null) return false;
    for (const member of Object.values(next)) pending.push(member);
  }
  return true;
}

// What the port asks of a BroadcastChannel.
type Broadcast = Pick<BroadcastChannel, "postMessage" | "addEventListener" | "removeEventListener">;

// The page's one BroadcastChannel; null where the browser has none.
function inboxChannel(): Broadcast | null {
  return typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(CHANNEL_NAME);
}

// The channel `inbox` between the tabs and windows of the browser (the
// design, 7.8), as a ChannelPort over one BroadcastChannel: what the page
// posts reaches the other tabs of the origin and never the page itself, which
// is the browser's own rule. A message that is not JSON is passed over.
//
// Where the browser has no BroadcastChannel, the port posts to no one and
// hears nothing: each tab is then on its own, and reports its own touches at
// its own pace (core/net/presence.ts), which hera takes as it takes any
// device's.
export function browserChannel(channel: Broadcast | null = inboxChannel()): ChannelPort {
  if (channel === null) return { post: () => undefined, subscribe: () => () => undefined };
  return {
    post: (message) => channel.postMessage(message),
    subscribe: (listener) => {
      const heard = (event: MessageEvent<unknown>): void => {
        if (isJson(event.data)) listener(event.data);
      };
      channel.addEventListener("message", heard);
      return () => channel.removeEventListener("message", heard);
    },
  };
}

// Copies `text` to the system's clipboard, and says whether it was taken:
// false where the browser gives the page no clipboard, as on an origin that
// is not secure, and when it refuses the write, as without a tap of John's.
export async function copyText(text: string, clipboard: Pick<Clipboard, "writeText"> | undefined = navigator.clipboard): Promise<boolean> {
  if (clipboard === undefined) return false;
  try {
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

// What the page asks of the browser's service worker container: one registration.
export interface WorkerContainer {
  register(url: string, options: { scope: string }): Promise<unknown>;
}

// The worker at `url`, registered for the whole origin. A registration that
// fails, by a rejection or by a throw, is caught here and told to `report`
// once: the client's own words and the error's name, or the kind of what is
// no error, and never its message or a value, which may hold a URL (as
// faultReport has it for the engine's faults, core/net/sync.ts). Nothing else
// follows from it: the promise resolves either way, so the page that does
// not await it runs on without a worker.
export async function registerWorker(container: WorkerContainer, url: string, report: (line: string) => void): Promise<void> {
  try {
    await container.register(url, { scope: "/" });
  } catch (error) {
    report("worker not registered: " + (error instanceof Error ? error.name : typeof error));
  }
}

// The events of the document that are John's input (CC-16; the design,
// section 8): a key or a pointer going down, and a field's change of text.
// The last is the text that reaches a field without a key: dictated, pasted
// from a menu, corrected, or swipe-typed on a phone. The browser fires
// `input` for a user's change of a field alone, never for a value the page
// sets, which is CC-16's own line between the two.
const INPUT_EVENTS: readonly string[] = ["keydown", "pointerdown", "input"];

// Calls `noted` at each event of `target`, the document, that is John's
// input: presence's touch, and the filter's idle clock (until J208 the start
// of the ten idle minutes after which Positron text went, too). Each is heard as it is captured, so that no screen
// stops it first, and passively: the listener prevents nothing. main.tsx
// starts it, here so that a test can run it without a browser.
export function watchInput(target: { addEventListener: (type: string, listener: () => void, options: { capture: boolean; passive: boolean }) => void }, noted: () => void): void {
  for (const type of INPUT_EVENTS) target.addEventListener(type, noted, { capture: true, passive: true });
}

// Every event of the document that says John is at the page (his ruling of
// 2026-12-03; core/app/unseen.ts): those of INPUT_EVENTS, and a pointer that
// only moves, a wheel and a touch that begins, none of which is input to
// presence. The first of them after a hidden page was shown ends the moment
// in which the page may still reload by itself, and each begins anew the
// two minutes for which a shown page must be left alone before it may
// (J209).
const EVERY_INPUT: readonly string[] = [...INPUT_EVENTS, "pointermove", "wheel", "touchstart"];

// Calls `noted` at each event of `target`, the document, that says John is
// at the page, as each is captured, and passively.
export function watchEveryInput(target: { addEventListener: (type: string, listener: () => void, options: { capture: boolean; passive: boolean }) => void }, noted: () => void): void {
  for (const type of EVERY_INPUT) target.addEventListener(type, noted, { capture: true, passive: true });
}

// The media query that holds where a pointer of the device is one that rests on what it points at: a mouse or a
// trackpad, the first pointer of a desk's computer and a second one of a tablet that has one attached, and no finger.
const RESTING_POINTER = "(any-hover: hover) and (any-pointer: fine)";

// Whether a pointer rests on the page now, as far as the browser says: the
// device has a pointer that hovers, and an element of the page is under
// one. A phone's page has none, whatever it last touched: a finger leaves
// `:hover` on what it tapped, and is no longer there. A tablet with a
// trackpad is taken to have one wherever `:hover` holds, a finger's last
// tap among it: nothing then reloads by itself in the moment after a
// showing, which is the side to err on. A window that answers no media
// query, and a document that cannot be asked, has none.
export function pointerRests(win: { matchMedia?: (query: string) => { matches: boolean } }, doc: { querySelector: (selector: string) => unknown }): boolean {
  try {
    return win.matchMedia?.(RESTING_POINTER).matches === true && doc.querySelector(":hover") !== null;
  } catch {
    return false;
  }
}

// The fields of the page that hold text John types: a composer, a sheet's
// text, a search, a quick reply. A range, a checkbox and a choice hold none.
const TEXT_FIELDS = 'textarea, input[type="text"], input[type="search"], input:not([type])';

// Whether any field of the page holds text that John typed (the design,
// 9.3; `typing` of core/app/session.ts): a tab does not reload by itself
// over it, whichever screen's it is and whether or not a store keeps it.
// What is given back says so of a document at each asking.
//
// A field counts once John has put text into it since it was drawn, which
// the browser says by `input` (a key, a paste, a dictation, never a value
// that the page sets), heard on `target`, the document, as it is captured;
// and for as long as that field then holds any text. A field that only
// shows what the page put there is none: Settings draws the question of
// its Why link in a field, the default's words or his own as they are
// stored, and a rule that did not ask for his typing would have a page with
// Settings in front hold text always, and so never reload by itself.
// A field he typed into and emptied holds none; one that the page drew
// anew, as on a return to its screen, is another field. A document that
// cannot be asked is taken to hold some: nothing is then known to be safe
// to lose.
export function typedText(target: { addEventListener: (type: string, listener: (event: { target: unknown }) => void, options: { capture: boolean; passive: boolean }) => void }):
  (doc: { querySelectorAll: (selector: string) => Iterable<unknown> }) => boolean {
  const typed = new WeakSet<object>();
  target.addEventListener("input", (event) => {
    const field = event.target;
    if (typeof field === "object" && field !== null) typed.add(field);
  }, { capture: true, passive: true });
  return (doc) => {
    try {
      for (const field of doc.querySelectorAll(TEXT_FIELDS)) {
        if (typeof field !== "object" || field === null || !typed.has(field)) continue;
        const value: unknown = Reflect.get(field, "value");
        if (typeof value === "string" && value !== "") return true;
      }
      return false;
    } catch {
      return true;
    }
  };
}

// The list's scroller: the one child of the list's pane that scrolls (ui/Frame.tsx).
const LIST_SCROLLER = '[data-testid="list"] > .scroll';

// What scrolls, as much as the two functions below read and set of it.
interface Scroller { scrollTop: number; readonly scrollHeight: number; readonly clientHeight: number }

// Whether `found` is an element that scrolls.
function isScroller(found: unknown): found is Scroller {
  return typeof found === "object" && found !== null && typeof Reflect.get(found, "scrollTop") === "number" && typeof Reflect.get(found, "scrollHeight") === "number";
}

// How far the list is scrolled now, in whole pixels, for the entry's state
// to keep through a reload (`scroll` of core/app/routes.ts); null for a page
// that draws no list, as an item's page in one column, and for a list at its
// top, which is where a list drawn anew stands anyway.
export function listOffset(doc: { querySelector: (selector: string) => unknown }): number | null {
  const scroller: unknown = doc.querySelector(LIST_SCROLLER);
  if (!isScroller(scroller)) return null;
  const offset = Math.round(scroller.scrollTop);
  return offset > 0 ? offset : null;
}

// Puts the list back where it stood before a reload, `offset` pixels down,
// once: at the first call that finds the list drawn tall enough to stand
// there. It says whether it is done with: true once the list was put there,
// false while it is still too short, as it is until its rows are drawn.
export function putListAt(doc: { querySelector: (selector: string) => unknown }, offset: number): boolean {
  const scroller: unknown = doc.querySelector(LIST_SCROLLER);
  if (!isScroller(scroller) || scroller.scrollHeight - scroller.clientHeight < offset) return false;
  scroller.scrollTop = offset;
  return true;
}

// A device with no keys to press, as far as the browser says: nothing of it hovers, and its one pointer is coarse. A phone and a tablet answer so; a
// tablet with a trackpad or a mouse does not, and may well have a keyboard.
const NO_KEYS = "(hover: none) and (pointer: coarse)";

// Whether the device has keys to press: false only where the browser says the above. A window that answers no media query is taken to have them,
// so that nothing is taken from a page on a guess.
export function hasKeys(win: { matchMedia?: (query: string) => { matches: boolean } } = window): boolean {
  try {
    return win.matchMedia?.(NO_KEYS).matches !== true;
  } catch {
    return true;
  }
}

// Whether a pointer can rest on this device's page at all, for a screen that keeps a pointer's place by its events (the chat's): false only where the
// browser says that nothing of the device hovers and its one pointer is coarse, a phone's finger and a tablet's. A finger is on the glass or it is
// nowhere, and what such a device tells of a mouse is no hand at rest. A window that answers no media query is taken to have a pointer that can rest,
// so that the rule of the resting pointer is kept on a guess, not dropped. (`pointerRests`, above, asks whether one rests on the page now.)
export function pointerCanRest(win: { matchMedia?: (query: string) => { matches: boolean } } = window): boolean {
  return hasKeys(win);
}

// The media query that holds in a window of the display mode the manifest asks for.
const STANDALONE = "(display-mode: standalone)";

// Whether the page runs in an installed app's window (the design, 9.1): its
// display mode is `standalone`, or the browser says so in iOS's own word,
// `standalone` of the navigator, which a Home Screen app has had since
// before the display modes. A window that answers no media query is a tab.
export function installedWindow(win: { matchMedia?: (query: string) => { matches: boolean } } = window, browser: object = navigator): boolean {
  return win.matchMedia?.(STANDALONE).matches === true || Reflect.get(browser, "standalone") === true;
}

// A service worker of a registration, as much as the port reads of it: its
// state, a message to it, and its changes of state.
interface RegisteredWorker {
  readonly state: string;
  postMessage(message: unknown): void;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

// A subscription of the browser's push manager, as much as the port reads of it.
interface ManagedSubscription {
  readonly endpoint: string;
  // Absent in a browser that does not say what a subscription was made with.
  readonly options?: { readonly applicationServerKey: ArrayBuffer | null } | undefined;
  getKey(name: "p256dh" | "auth"): ArrayBuffer | null;
  unsubscribe(): Promise<boolean>;
}

// The push manager of a registration, as much as the port asks of it.
interface SubscriptionManager {
  getSubscription(): Promise<ManagedSubscription | null>;
  subscribe(options: { userVisibleOnly: boolean; applicationServerKey: Uint8Array<ArrayBuffer> }): Promise<ManagedSubscription>;
}

// The page's registration, as much as the ports read of it: the worker that
// installs, the one that waits and the one that is active, each null for
// none; the browser's look for a new worker; `updatefound`, the browser's
// word that it found one, which is then the one installing; and, for web
// push (browserPush), its push manager and the notifications it shows, each
// absent in a browser that has none; and, for the notifications the page
// raises by itself (browserHere), the showing of one, and each shown one's
// tag and data.
export interface WorkerRegistration {
  readonly installing: RegisteredWorker | null;
  readonly waiting: RegisteredWorker | null;
  readonly active: RegisteredWorker | null;
  readonly pushManager?: SubscriptionManager | undefined;
  getNotifications?(): Promise<readonly { close(): void; readonly tag?: string; readonly data?: unknown; readonly title?: string; readonly body?: string }[]>;
  showNotification?(title: string, options: { body: string; tag: string; data: unknown }): Promise<void>;
  update(): Promise<unknown>;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

// The registration the page's start makes, kept as a promise (9.3):
// `container` is the browser's, which registerWorker is handed in the form
// that comes back here, so that it registers as before and its report of a
// failure stands; `registration` resolves with what the browser made of that
// one registration, and with null for one that failed, by a rejection or by
// a throw, and for one that the browser answered with nothing: a browser in
// which registration is blocked may resolve where it should reject, and the
// page then has no registration. Keeping registers nothing, and the promise
// is pending until the page registers.
export function keepRegistration(container: { register(url: string, options: { scope: string }): Promise<WorkerRegistration | null | undefined> }): { container: WorkerContainer; registration: Promise<WorkerRegistration | null> } {
  let keep: (registration: WorkerRegistration | null) => void = () => undefined;
  const registration = new Promise<WorkerRegistration | null>((resolve) => {
    keep = resolve;
  });
  return {
    registration,
    container: {
      register: async (url, options) => {
        try {
          const made = await container.register(url, options);
          keep(made ?? null);
          return made;
        } catch (error) {
          keep(null);
          throw error;
        }
      },
    },
  };
}

// What the ports ask of the browser's container of service workers: its events.
type WorkerEvents = Pick<ServiceWorkerContainer, "addEventListener" | "removeEventListener">;

// The timers the worker's port waits by, as the page's start hands them to core too.
interface Timers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
}

// How long a takeover is waited for at the most (9.3; the pre-flight's
// F15): a worker that was told to take over and has not, as one the old
// worker's open requests keep waiting, holds John's own Reload back no
// longer. A worker that was replaced meanwhile never becomes active, and
// says so itself by its state `redundant`, which ends the wait at once.
const TAKEOVER_MS = 5_000;

// The page's service worker, as the watch of updates takes it (WorkerPort
// of core/app/update.ts; the design, 9.3), over `registration`, the one the
// page's start made (keepRegistration), and the browser's container; null
// in a browser without service workers. Until the registration is known,
// and where it is null or rejects, no worker waits and none is found.
//
// - registered: false once the registration is known to be null or to have
//   rejected; true before that is known, and for a registration that was
//   made. Only a registration that failed says that the page has no worker.
// - update: the registration's own look for a new worker; what the browser
//   rejects it with is the caller's.
// - waiting: whether the registration holds a waiting worker now.
// - activateWaiting: posts `{ t: "skipWaiting", bundle }` to the waiting
//   worker, the message a worker of `bundle` takes over at and a worker of
//   another bundle ignores (sw/handlers.ts), and resolves once that
//   worker's state is `activated`, or `redundant`, as it is for a worker
//   that was replaced and will never take over, or after TAKEOVER_MS at the
//   latest, as it is for a worker of another bundle; at once where none
//   waits. It leaves no timer and no listener behind. Whether the worker
//   took over is not said by the promise: `waiting` says whether one still
//   waits.
// - onWaiting: `listener` is told when a worker the registration found
//   reaches `installed` while another is active, which is when it comes to
//   wait; and once at the start, where one already waits when the
//   registration is known, or when the listener comes after that. The
//   page's first worker installs with none active, and is no such moment.
// - onControllerChange: the container's `controllerchange`.
export function browserWorker(registration: Promise<WorkerRegistration | null>, timers: Timers, container: WorkerEvents | undefined = navigator.serviceWorker): WorkerPort | null {
  if (container === undefined) return null;
  // The registration once it is known; null before, and for none.
  let known: WorkerRegistration | null = null;
  // The registration is known to be none.
  let failed = false;
  const told = new Set<() => void>();
  // The workers whose install is followed, each once.
  const followed = new WeakSet<RegisteredWorker>();
  const settled = registration.catch(() => null).then((made) => {
    known = made;
    if (made === null) {
      failed = true;
      return null;
    }
    const follow = (): void => {
      const found = made.installing;
      if (found === null || followed.has(found)) return;
      followed.add(found);
      // Its first change of state ends the following: it has installed, and waits where another is active, or its install failed.
      const changed = (): void => {
        found.removeEventListener("statechange", changed);
        if (found.state === "installed" && made.active !== null) for (const listener of [...told]) listener();
      };
      found.addEventListener("statechange", changed);
    };
    made.addEventListener("updatefound", follow);
    // The browser may have found a worker before the registration was known here.
    follow();
    return made;
  });
  return {
    registered: () => !failed,
    update: async () => {
      await (await settled)?.update();
    },
    waiting: () => known !== null && known.waiting !== null,
    activateWaiting: (bundle) => {
      const waiting = known === null ? null : known.waiting;
      if (waiting === null) return Promise.resolve();
      return new Promise<void>((resolve) => {
        const over = (): void => {
          timers.clearTimeout(timer);
          waiting.removeEventListener("statechange", changed);
          resolve();
        };
        const changed = (): void => {
          if (waiting.state === "activated" || waiting.state === "redundant") over();
        };
        const timer = timers.setTimeout(over, TAKEOVER_MS);
        waiting.addEventListener("statechange", changed);
        waiting.postMessage({ t: "skipWaiting", bundle });
      });
    },
    onWaiting: (listener) => {
      // A listener of its own for each subscription, so that the same function may subscribe twice and end once.
      const mine = (): void => listener();
      told.add(mine);
      void settled.then((made) => {
        if (told.has(mine) && made !== null && made.waiting !== null) listener();
      });
      return () => {
        told.delete(mine);
      };
    },
    onControllerChange: (listener) => {
      const changed = (): void => listener();
      container.addEventListener("controllerchange", changed);
      return () => container.removeEventListener("controllerchange", changed);
    },
  };
}

// Hands `heard` the data of each message the page's service worker posts
// to the page (the design, 10.2), as it came: what it means is core's to
// say (routeToldByWorker of core/app/routes.ts). The function returned ends
// the listening. A browser without service workers posts nothing.
export function hearWorker(heard: (data: unknown) => void, container: WorkerEvents | undefined = navigator.serviceWorker): () => void {
  if (container === undefined) return () => undefined;
  const told = (event: MessageEvent<unknown>): void => heard(event.data);
  container.addEventListener("message", told);
  return () => container.removeEventListener("message", told);
}

// The window, as much as web push reads of it: the browser's own words for
// what it is, the registration once a worker of it is active, whether the
// browser has a push manager at all, the notifications' permission, and the
// display mode (installedWindow).
interface PushWindow {
  readonly navigator?: {
    readonly userAgent: string;
    readonly platform: string;
    readonly maxTouchPoints: number;
    readonly serviceWorker?: { readonly ready: Promise<{ readonly pushManager: SubscriptionManager }> } | undefined;
  } | undefined;
  readonly matchMedia?: ((query: string) => { matches: boolean }) | undefined;
  readonly PushManager?: unknown;
  readonly Notification?: { readonly permission: Permission; requestPermission(): Promise<Permission> } | undefined;
}

// The bytes in base64url; none for a key the browser does not give.
function keyText(key: ArrayBuffer | null): string {
  return toBase64Url(new Uint8Array(key ?? new ArrayBuffer(0)));
}

// A subscription as the model of push takes it: its address, its two keys
// in base64url, and the key it was made under, in base64url too, null where
// the browser does not say.
function subscriptionOf(made: ManagedSubscription): BrowserSubscription {
  const serverKey = made.options?.applicationServerKey ?? null;
  return { endpoint: made.endpoint, p256dh: keyText(made.getKey("p256dh")), auth: keyText(made.getKey("auth")), serverKey: serverKey === null ? null : keyText(serverKey) };
}

// Whether the browser says it is an iPhone, an iPod or an iPad.
const IOS_AGENT = /iPhone|iPod|iPad/;

// The browser's own words for what it is, as much as the rule of iOS reads of them.
export interface BrowserSays { readonly userAgent: string; readonly platform: string; readonly maxTouchPoints: number }

// Whether the page runs on iOS or iPadOS: the one rule of it, which both
// ports of a browser's notifications read (browserPush, browserHere). An
// iPhone, an iPod and an iPad that says what it is are told by the user
// agent. An iPad has said since iPadOS 13 that it is a Mac, in its agent
// (`Macintosh`) and in its platform (`MacIntel`) alike, so that sites serve
// it their desktop pages: it is told by its touch points. A Mac has no
// touch screen and says 0; an iPad says 5. So `MacIntel` with more than one
// touch point is an iPad, and any other `MacIntel` a Mac. No other platform
// is asked for its touch points: a Windows or an Android device with a
// touch screen is no iOS.
export function iosBrowser(browser: BrowserSays): boolean {
  return IOS_AGENT.test(browser.userAgent) || (browser.platform === "MacIntel" && browser.maxTouchPoints > 1);
}

// The browser's side of web push, as the model of push takes it (PushPort
// of core/push.ts; the design, 10.2); null where there is no navigator.
//
// - supported: a service worker, a push manager and notifications all exist.
// - ios: iOS or iPadOS, by the one rule of it (iosBrowser): an iPhone's, an
//   iPod's or an iPad's user agent, or the platform `MacIntel` with more than
//   one touch point, which is an iPad that says it is a Mac. On iOS only the
//   Home Screen app may subscribe.
// - standalone: the window is an installed app's (installedWindow).
// - permission, requestPermission: the notifications' own. The prompt is
//   asked in the call itself, with nothing awaited before it, since a
//   browser shows it only for a tap (10.2). Without notifications the
//   permission reads `default`, and nothing is asked.
// - current, unsubscribe: the push manager's of `registration`, the one
//   the page's start made and keeps (keepRegistration), whether or not a
//   worker of it is active yet: a subscription is the registration's. Where
//   the page has no registration, because the browser refused it or
//   answered with nothing, the browser holds no subscription of this page:
//   `current` is null and `unsubscribe` does nothing, at once. Neither
//   waits for an active worker (`ready`), which never comes where the
//   registration was refused or its first install failed.
// - subscribe: a subscription is made under the bytes `serverKey` spells in
//   base64url, hera's key, and for notifications the browser shows, the
//   only kind a browser allows. A key out of form rejects first, with
//   nothing asked of the browser; so does a page with no registration.
//   Else an active worker is waited for (`ready`), which a subscription
//   needs, no longer than TAKEOVER_MS on `timers`, the wait of a takeover:
//   at that bound it rejects, and leaves no timer behind. The subscription
//   is the ready registration's push manager's.
// - closeCards: closes every notification the page's registration shows,
//   the cards the worker drew for pushes; nothing where there is no
//   registration, or none that lists them.
//
// Where push is not supported the browser holds no subscription: `current`
// is null, `unsubscribe` and `closeCards` do nothing and `subscribe`
// rejects, and neither the registration nor an active worker is waited for.
export function browserPush(registration: Promise<WorkerRegistration | null> | null, timers: Timers,
  win: PushWindow | undefined = typeof window === "undefined" ? undefined : window): PushPort | null {
  const browser = win?.navigator;
  if (win === undefined || browser === undefined) return null;
  const worker = browser.serviceWorker, notifications = win.Notification;
  const supported = worker !== undefined && win.PushManager !== undefined && notifications !== undefined;
  // The page's registration once it is known; null for none, for one that failed, and where push is not supported.
  const made: Promise<WorkerRegistration | null> = !supported || registration === null ? Promise.resolve(null) : registration.catch(() => null);
  // The ready registration, waited for no longer than a takeover is.
  const ready = (from: { readonly ready: Promise<{ readonly pushManager: SubscriptionManager }> }): Promise<{ readonly pushManager: SubscriptionManager }> =>
    new Promise((resolve, reject) => {
      const timer = timers.setTimeout(() => reject(new Error("no service worker became active")), TAKEOVER_MS);
      from.ready.then((active) => {
        timers.clearTimeout(timer);
        resolve(active);
      }, (error: unknown) => {
        timers.clearTimeout(timer);
        reject(error instanceof Error ? error : new Error("no service worker became active"));
      });
    });
  return {
    supported,
    ios: iosBrowser(browser),
    standalone: installedWindow(win, browser),
    permission: () => (notifications === undefined ? "default" : notifications.permission),
    requestPermission: () => (notifications === undefined ? Promise.resolve("default") : notifications.requestPermission()),
    current: async () => {
      const held = await (await made)?.pushManager?.getSubscription() ?? null;
      return held === null ? null : subscriptionOf(held);
    },
    subscribe: async (serverKey) => {
      if (!supported || worker === undefined) throw new Error("push is not supported");
      const key = fromBase64Url(serverKey);
      if (key === null) throw new RangeError("a server key out of form");
      if ((await made) === null) throw new Error("no service worker is registered");
      const push = (await ready(worker)).pushManager;
      return subscriptionOf(await push.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
    },
    unsubscribe: async () => {
      await (await (await made)?.pushManager?.getSubscription())?.unsubscribe();
    },
    closeCards: async () => {
      for (const card of await (await made)?.getNotifications?.() ?? []) card.close();
    },
  };
}

// The window and the document, as much as the page's own notifications read
// of them: the browser's own words for what it is, the notifications'
// permission, and whether the document is visible and has the focus.
interface HereWindow {
  readonly navigator?: BrowserSays | undefined;
  readonly Notification?: { readonly permission: Permission; requestPermission(): Promise<Permission> } | undefined;
  addEventListener?(type: string, listener: () => void): void;
  removeEventListener?(type: string, listener: () => void): void;
}
interface HereDocument {
  readonly visibilityState: string;
  hasFocus(): boolean;
  addEventListener?(type: string, listener: () => void): void;
  removeEventListener?(type: string, listener: () => void): void;
}

// The browser's side of the notifications a loaded page raises by itself,
// as their model takes it (HerePort of core/notifyHere.ts; J224).
//
// - supported: notifications exist, and the page has a registration to
//   raise them through, with which a notification can be shown. It is false
//   until the registration the page's start makes is known, and stays so
//   where there is none: `registration` is null in a browser without service
//   workers, and resolves with none where the browser refused it. There the
//   page raises nothing and Settings draws no switch. `known` settles once
//   that is known.
// - ios: iOS or iPadOS, by the one rule of it (iosBrowser), which web push's
//   port reads too. A page there is suspended once it is in the background,
//   an installed app's and a Safari tab's alike, so its model offers no
//   notifications of the page's own (core/notifyHere.ts; CC-206). False
//   for a window that has no navigator.
// - permission, requestPermission: the notifications' own, as web push's
//   (browserPush): the prompt is asked in the call itself, with nothing
//   awaited before it, since a browser shows it only for a press.
// - looking: the document is visible and has the focus, each as the browser
//   says it at that moment. A hidden tab is not visible; a window behind
//   another, and a browser that is not the application in front, have no
//   focus.
// - watch: the model is told at the window's `focus` and `blur` and at the
//   document's `visibilitychange`, the three at which `looking` may change;
//   what is returned ends the telling.
// - show: the card is raised by the page's registration
//   (`showNotification`), with its body, its tag and its data and nothing
//   else, so that a press on it is the worker's to answer, as a press on a
//   push's card is (sw/push.ts, `onClick`): that works in a tab, and after
//   the page that raised it is gone. A page with no registration, because
//   the browser refused it, rejects, and so does a registration with no
//   active worker yet, by the browser's own rule.
// - closeWhere: of the notifications the registration shows, each whose
//   data says the page raised it (BY_PAGE) and which `gone` takes is
//   closed. `gone` is handed its tag and what it says, its title and its
//   body as the browser holds them, null where the browser gives either as
//   no text: by these the model tells a notification of a session's words
//   from one of the two fixed lines (C1.6; core/notifyHere.ts,
//   `#takeStock`). A push's card carries no such mark and is never closed
//   here. Nothing where there is no registration, or none that lists them.
// - closeTagged: of the notifications the registration shows, each under
//   one of the tags is closed, whoever raised it, a push's card or the
//   page's own: the cards of items that closed well (J261; CC-232). Nothing
//   where there is no registration, or none that lists them.
export function browserHere(registration: Promise<WorkerRegistration | null> | null,
  win: HereWindow | undefined = typeof window === "undefined" ? undefined : window,
  doc: HereDocument | undefined = typeof document === "undefined" ? undefined : document): HerePort | null {
  if (win === undefined || doc === undefined) return null;
  const notifications = win.Notification;
  const made: Promise<WorkerRegistration | null> = notifications === undefined || registration === null ? Promise.resolve(null) : registration.catch(() => null);
  let registered = false;
  const known = made.then((held) => {
    registered = held !== null && held.showNotification !== undefined;
  });
  return {
    get supported(): boolean {
      return registered;
    },
    known,
    ios: win.navigator !== undefined && iosBrowser(win.navigator),
    permission: () => (notifications === undefined ? "default" : notifications.permission),
    requestPermission: () => (notifications === undefined ? Promise.resolve("default") : notifications.requestPermission()),
    looking: () => doc.visibilityState === "visible" && doc.hasFocus(),
    watch: (changed) => {
      const told = (): void => changed();
      win.addEventListener?.("focus", told);
      win.addEventListener?.("blur", told);
      doc.addEventListener?.("visibilitychange", told);
      return () => {
        win.removeEventListener?.("focus", told);
        win.removeEventListener?.("blur", told);
        doc.removeEventListener?.("visibilitychange", told);
      };
    },
    show: async (card) => {
      const held = await made;
      if (held === null || held.showNotification === undefined) throw new Error("no service worker is registered");
      await held.showNotification(card.title, { body: card.body, tag: card.tag, data: card.data });
    },
    closeWhere: async (gone) => {
      for (const card of await (await made)?.getNotifications?.() ?? []) {
        const { data, tag, title, body } = card;
        if (typeof data !== "object" || data === null || !("by" in data) || data.by !== BY_PAGE || typeof tag !== "string") continue;
        if (gone(tag, typeof title === "string" && typeof body === "string" ? { title, body } : null)) card.close();
      }
    },
    closeTagged: async (tags) => {
      for (const card of await (await made)?.getNotifications?.() ?? []) if (typeof card.tag === "string" && tags.has(card.tag)) card.close();
    },
  };
}

// The app badge (S5.3; the design, section 8), where the browser has one:
// a count above 0 is set, and 0 clears the badge. Each is called as the
// browser's own member, and what the browser rejects it with is dropped: a
// badge that could not be set is no fault of the page. Null in a browser
// without one. In every browser the count John sees is the title's
// (pageTitle of core/app/routes.ts) and, since J228, the same number drawn
// on the tab's icon (ui/tabIcon.ts), which a pinned tab shows where it
// shows no title; and since J250 the badge is set to that number too while
// a pairing is in force (CC-224; `titleCarries` of core/app/inboxApp.ts).
export function browserBadge(browser: { setAppBadge?(count?: number): Promise<void>; clearAppBadge?(): Promise<void> } = navigator): { set(count: number): void } | null {
  if (typeof browser.setAppBadge !== "function" || typeof browser.clearAppBadge !== "function") return null;
  return {
    set: (count) => {
      const asked = count > 0 ? browser.setAppBadge?.(count) : browser.clearAppBadge?.();
      asked?.catch(() => undefined);
    },
  };
}
