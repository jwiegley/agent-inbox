// The browser's side of core's ports (core/ports.ts): what core takes as an
// argument because it names nothing of the DOM (the design, 7.1). main.tsx
// hands these to the app, and a screen copies a text through copyText. And
// the worker's registration and the listening for John's input, which
// main.tsx starts, here so that a test can run them without a browser; and
// whether the window is an installed app's, which Settings asks.
import { CHANNEL_NAME } from "./core/ports";
import type { ChannelPort, LockPort } from "./core/ports";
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
// input: presence's touch, and the start of the ten idle minutes after which
// Positron text goes. Each is heard as it is captured, so that no screen
// stops it first, and passively: the listener prevents nothing. main.tsx
// starts it, here so that a test can run it without a browser.
export function watchInput(target: { addEventListener: (type: string, listener: () => void, options: { capture: boolean; passive: boolean }) => void }, noted: () => void): void {
  for (const type of INPUT_EVENTS) target.addEventListener(type, noted, { capture: true, passive: true });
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
