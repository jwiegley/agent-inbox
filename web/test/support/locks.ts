// The Web Locks of a browser, for the tests: one lock manager for the tabs of
// a test, each tab with a port of its own (core/ports.ts). The rule is the
// Web Locks': shared holders exclude an exclusive one, an exclusive holder
// excludes all, and waiting requests are granted in the order asked. A
// request with ifAvailable never waits: where the lock is not free at once,
// its callback is called with false, and holds nothing.
//
// And the BroadcastChannel between those tabs: each tab's port hears what the
// others post, and never what it posted itself.
import type { ChannelPort, LockPort } from "../../src/core/ports";
import type { JsonValue } from "../../src/core/wire/json";

type Mode = "exclusive" | "shared";

// One name's holders, and the requests that wait for it, first asked first.
interface Named {
  exclusive: number;
  shared: number;
  readonly waiting: { readonly mode: Mode; readonly grant: () => void }[];
}

// Whether a request of `mode` could hold `lock` beside its holders.
function free(lock: Named, mode: Mode): boolean {
  return lock.exclusive === 0 && (mode === "shared" || lock.shared === 0);
}

export class TestLocks {
  readonly #names = new Map<string, Named>();

  // A tab's port. Every port asks the one manager, as every tab of a browser asks its origin's.
  port(): LockPort {
    return { request: (name, options, held) => this.#request(name, options.mode, options.ifAvailable === true, held) };
  }

  // How many holders `name` has now, of each mode.
  held(name: string): { exclusive: number; shared: number } {
    const lock = this.#names.get(name);
    return { exclusive: lock?.exclusive ?? 0, shared: lock?.shared ?? 0 };
  }

  #named(name: string): Named {
    const known = this.#names.get(name);
    if (known !== undefined) return known;
    const lock: Named = { exclusive: 0, shared: 0, waiting: [] };
    this.#names.set(name, lock);
    return lock;
  }

  #request<T>(name: string, mode: Mode, ifAvailable: boolean, held: (granted: boolean) => Promise<T>): Promise<T> {
    const lock = this.#named(name);
    // A request never overtakes one that waits.
    if (free(lock, mode) && lock.waiting.length === 0) {
      lock[mode] += 1;
      return this.#hold(lock, mode, held);
    }
    if (ifAvailable) return Promise.resolve().then(() => held(false));
    return new Promise<void>((grant) => {
      lock.waiting.push({ mode, grant });
    }).then(() => this.#hold(lock, mode, held));
  }

  // The lock is the request's, and counted: the callback runs, as a browser
  // calls it, in a turn of its own, and the lock is let go when what it
  // returned settles, either way. The request settles after that, as it did.
  #hold<T>(lock: Named, mode: Mode, held: (granted: boolean) => Promise<T>): Promise<T> {
    return Promise.resolve().then(() => held(true)).finally(() => {
      lock[mode] -= 1;
      // Granted in the order asked: the first that waits, and every one after it that can hold beside it.
      for (let next = lock.waiting[0]; next !== undefined && free(lock, next.mode); next = lock.waiting[0]) {
        lock.waiting.shift();
        lock[next.mode] += 1;
        next.grant();
      }
    });
  }
}

// One tab of `locks`, and its end. A browser lets go of every lock of a page
// that is closed, reloaded or discarded, whatever the page's code was still
// waiting for; `close` does that for the locks asked through this port.
export function closableTab(locks: TestLocks): { port: LockPort; close: () => void } {
  const inner = locks.port();
  let close: () => void = () => {};
  const closed = new Promise<void>((resolve) => {
    close = resolve;
  });
  const port: LockPort = {
    request: <T>(name: string, options: { mode: Mode; ifAvailable?: boolean }, held: (granted: boolean) => Promise<T>): Promise<T> =>
      // What the page's callback would have returned is of no use to a page that is gone.
      inner.request(name, options, (granted) => Promise.race([held(granted), closed.then(() => undefined as T)])),
  };
  return { port, close };
}

// The channel of a browser's tabs, for the tests: one for the tabs of a
// test, each tab with a port of its own (core/ports.ts). What a tab posts
// reaches every listener of every other tab, after a microtask and never
// within the post, each with a copy of its own, as a browser clones what is
// posted; the tab that posted hears nothing of it.
export class TestChannel {
  // Each tab's listeners, in the order they subscribed.
  readonly #tabs: Set<(message: JsonValue) => void>[] = [];

  // A tab's port.
  port(): ChannelPort {
    const own = new Set<(message: JsonValue) => void>();
    this.#tabs.push(own);
    return {
      post: (message) => {
        // Taken as it is now: what the poster does to its value afterwards reaches nobody.
        const posted = JSON.stringify(message);
        queueMicrotask(() => {
          for (const tab of this.#tabs) {
            if (tab === own) continue;
            for (const listener of [...tab]) listener(JSON.parse(posted) as JsonValue);
          }
        });
      },
      subscribe: (listener) => {
        // A listener of its own for each subscription, so that one function subscribed twice ends once for each.
        const heard = (message: JsonValue): void => listener(message);
        own.add(heard);
        return () => {
          own.delete(heard);
        };
      },
    };
  }
}
