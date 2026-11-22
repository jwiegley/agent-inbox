// Stand-ins for what the service worker's handlers take of their scope (W5's
// Tasks 19 and 20): a cache storage, a network keyed by path, and the
// handlers' deps over a test's clock. Node has no worker's scope, and a test
// reaches no network.
import type { SwCache, SwCaches, SwDeps } from "../../src/sw/handlers";
import type { TestClock } from "./clock";

// The origin the worker's tests stand at, and the one `swDeps` gives unless told another.
const ORIGIN = "https://inbox.vulcan.lan";

// One cache: what was put, by its key, in the order the keys first came.
export class FakeCache implements SwCache {
  readonly #entries = new Map<string, Response>();
  readonly #onPut: () => void;

  constructor(onPut: () => void) {
    this.#onPut = onPut;
  }

  // What was last put under `key`, as a response of its own that can be read; undefined for a key nothing was put under.
  match(key: string): Promise<Response | undefined> {
    return Promise.resolve(this.#entries.get(key)?.clone());
  }

  put(key: string, response: Response): Promise<void> {
    this.#onPut();
    this.#entries.set(key, response);
    return Promise.resolve();
  }

  keys(): Promise<string[]> {
    return Promise.resolve([...this.#entries.keys()]);
  }

  // The keys as they stand, without a wait.
  get paths(): string[] {
    return [...this.#entries.keys()];
  }
}

// A cache storage as far as the handlers use one. `open` makes the cache
// where there is none, as the browser's does; `match` and `paths` make none.
export class FakeCaches implements SwCaches {
  readonly #caches = new Map<string, FakeCache>();
  // Every put ever made, into any cache of this storage, a deleted one's included.
  puts = 0;

  open(name: string): Promise<FakeCache> {
    let cache = this.#caches.get(name);
    if (cache === undefined) {
      cache = new FakeCache(() => { this.puts += 1; });
      this.#caches.set(name, cache);
    }
    return Promise.resolve(cache);
  }

  match(key: string, options: { cacheName: string }): Promise<Response | undefined> {
    return this.#caches.get(options.cacheName)?.match(key) ?? Promise.resolve(undefined);
  }

  // The names of the caches that stand, in the order they were made.
  keys(): Promise<string[]> {
    return Promise.resolve([...this.#caches.keys()]);
  }

  delete(name: string): Promise<boolean> {
    return Promise.resolve(this.#caches.delete(name));
  }

  // The keys of the cache `name`, in the order they were first put; none for a cache that does not stand.
  paths(name: string): string[] {
    return this.#caches.get(name)?.paths ?? [];
  }
}

// A network of the routes given, keyed by path: a request's query and
// fragment choose no route, and a path alone is read at the tests' origin.
// `asked` holds the path of every request in the order asked. A path no
// route names rejects with a TypeError, as a fetch that failed does; and a
// signal that aborts, or had aborted, ends the wait with the signal's reason,
// whatever the route would have answered.
export function fakeNet(routes: Record<string, () => Response | Promise<Response>>): { fetch: SwDeps["fetch"]; asked: string[] } {
  const asked: string[] = [];
  const fetch: SwDeps["fetch"] = (url, init) => {
    const path = new URL(url, ORIGIN).pathname;
    asked.push(path);
    return new Promise<Response>((resolve, reject) => {
      const signal = init?.signal ?? null;
      if (signal?.aborted === true) {
        reject(signal.reason);
        return;
      }
      signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
      const route = routes[path];
      if (route === undefined) reject(new TypeError("fetch failed"));
      else Promise.resolve().then(route).then(resolve, reject);
    });
  };
  return { fetch, asked };
}

// The handlers' deps over the test's clock: the tests' origin, a bundle of
// zeros, an empty cache storage and a network with no route, each replaced
// by what `o` gives.
export function swDeps(clock: TestClock, o: Partial<SwDeps>): SwDeps {
  return {
    bundle: "0".repeat(64),
    origin: ORIGIN,
    fetch: fakeNet({}).fetch,
    caches: new FakeCaches(),
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    ...o,
  };
}
