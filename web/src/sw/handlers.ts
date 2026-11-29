// The service worker's handlers (the design, 9.2 and 9.3; 6.1's P8): what
// install puts into the cache, what activate deletes, how a request is
// answered, and the one message that makes a waiting worker take over. Which
// request is answered, and how, is the rules' to say (rules.ts); this file
// does what they say, with the worker's scope handed in, so that each rule
// is tested without a browser.
//
// The cache holds one bundle's files, put at install and at no other time:
// no handler of a request puts anything, and none makes the cache where it
// does not stand. So an answer from the cache is a file of this very build,
// and nothing hera served to the page afterwards is ever kept here.
import { cacheName, classify, filesOf, INDEX_KEY, NAVIGATE_TIMEOUT_MS } from "./rules";

// One cache as install fills it, and the cache storage as the handlers use
// it: the worker hands its own `caches`, a test a stand-in.
export interface SwCache {
  put(key: string, response: Response): Promise<void>;
}
export interface SwCaches {
  open(name: string): Promise<SwCache>;
  // What the cache `options.cacheName` holds under `key`. It makes no cache: one that does not stand holds nothing.
  match(key: string, options: { cacheName: string }): Promise<Response | undefined>;
  keys(): Promise<string[]>;
  delete(name: string): Promise<boolean>;
}

// What the handlers take of the worker's scope: the bundle this worker was
// built with, its own origin, the network, the cache storage and a timer.
export interface SwDeps {
  bundle: string;
  origin: string;
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  caches: SwCaches;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (id: unknown) => void;
}

// What a handler reads of a request. A Request is one; a test hands a plain
// object, since Node makes no navigation.
export interface RequestLike {
  method: string;
  url: string;
  mode: string;
}

// The paths an install asks for besides the build's files: the build's list,
// and the index, which hera serves at `/` and at every client route and at
// no path of its own.
const BUILD_LIST = "/build.json";
const INDEX_PATH = "/";

// The mark of its bundle that the stamp wrote into the index.
function bundleMark(bundle: string): string {
  return '<meta name="inbox-bundle" content="' + bundle + '">';
}

// A file of an install, asked of hera itself, past what the browser kept of
// an earlier build: its answer when that is a 200, and an error otherwise.
async function fresh(path: string, deps: SwDeps): Promise<Response> {
  const response = await deps.fetch(path, { cache: "no-store" });
  if (response.status !== 200) throw new Error("not installed: " + path + " answered " + String(response.status));
  return response;
}

// 9.2's first row. The build's list is read, then the index, then each file
// the list names, and only when all of them came, and are this bundle's, is
// the cache made and filled: each file under its own path, the index under
// INDEX_KEY. The list must be this bundle's by its id and hold nothing but
// files of a build (filesOf); the index must carry this bundle's mark. A
// worker whose build has been replaced on hera since it was fetched
// therefore fails its install, and the next one, of the newer script,
// installs in its place: no worker fills its cache from another build's
// files. A put that fails takes the cache with it, so the cache is one
// bundle's files whole, or it does not exist.
export async function install(deps: SwDeps): Promise<void> {
  const list: unknown = await (await fresh(BUILD_LIST, deps)).json();
  const files = filesOf(list, deps.bundle);
  if (files === null) throw new Error("not installed: " + BUILD_LIST + " is not this bundle's");
  const index = await fresh(INDEX_PATH, deps);
  if (!(await index.clone().text()).includes(bundleMark(deps.bundle))) throw new Error("not installed: the index is not this bundle's");
  const entries: [string, Response][] = [[INDEX_KEY, index]];
  for (const file of files) entries.push([file, await fresh(file, deps)]);
  const name = cacheName(deps.bundle);
  const cache = await deps.caches.open(name);
  try {
    for (const [key, response] of entries) await cache.put(key, response);
  } catch (error) {
    await deps.caches.delete(name);
    throw error;
  }
}

// 9.2's last row: every cache whose name is not this bundle's is deleted.
// The origin's caches are the worker's alone, so whatever else stands there
// is an earlier build's.
export async function activate(deps: SwDeps): Promise<void> {
  const own = cacheName(deps.bundle);
  const names = await deps.caches.keys();
  await Promise.all(names.filter((name) => name !== own).map((name) => deps.caches.delete(name)));
}

// What this bundle's cache holds under `key`, when it stands and can be
// read. A cache the browser cannot read is as if it held nothing: the
// request is then the network's, as it would be with no worker.
async function kept(key: string, deps: SwDeps): Promise<Response | undefined> {
  try {
    return await deps.caches.match(key, { cacheName: cacheName(deps.bundle) });
  } catch {
    return undefined;
  }
}

// A file of the build: the cache's own answer for its path, a query and a
// fragment left out, as the file was put; else the network's answer to the
// request's own address. Nothing is put.
async function buildFile(url: string, deps: SwDeps): Promise<Response> {
  return (await kept(new URL(url).pathname, deps)) ?? deps.fetch(url);
}

// What the network came to for a navigation: its answer, or what it failed with.
type Outcome = { response: Response } | { failure: unknown };

// A navigation to a client route: the network's answer to the request's own
// address, which hera answers with the index, when it comes with status 200
// within NAVIGATE_TIMEOUT_MS; so a newer shell is taken whenever hera can
// give one. Otherwise the cached index answers, and the request still on its
// way is aborted. With no cached index there is nothing to serve in the
// network's place: the answer is then whatever the network gives, or the
// failure it fails with, however long it takes.
async function navigation(url: string, deps: SwDeps): Promise<Response> {
  const stop = new AbortController();
  // The failure is kept as a value, so that nothing rejects unheard while the cached index answers.
  const network: Promise<Outcome> = deps.fetch(url, { signal: stop.signal }).then((response) => ({ response }), (failure: unknown) => ({ failure }));
  let timer: unknown;
  const timeUp = new Promise<null>((resolve) => {
    timer = deps.setTimeout(() => resolve(null), NAVIGATE_TIMEOUT_MS);
  });
  const first = await Promise.race([network, timeUp]);
  deps.clearTimeout(timer);
  if (first !== null && "response" in first && first.response.status === 200) return first.response;
  const index = await kept(INDEX_KEY, deps);
  if (index !== undefined) {
    stop.abort();
    return index;
  }
  const last = await network;
  if ("response" in last) return last.response;
  throw last.failure;
}

// The answer to a request, by the rules' table (classify); null where the
// worker does not answer, and the request goes as if no worker stood there.
export function respond(request: RequestLike, deps: SwDeps): Promise<Response> | null {
  switch (classify(request, deps.origin)) {
    case "pass":
      return null;
    case "navigate":
      return navigation(request.url, deps);
    case "cached":
      return buildFile(request.url, deps);
  }
}

// A message of the page (9.3): an object whose `t` is `skipWaiting` and
// whose `bundle` is `own`, the bundle this worker was built with, makes the
// waiting worker take over, which is what Reload asks; anything else is
// ignored. The page cannot tell whose bundle the worker that waits is of,
// so it names the bundle it means, and a worker of another bundle waits on.
// A message that names no bundle, which a page built before the message
// named one posts, takes nothing over.
export function onMessage(data: unknown, own: string, skipWaiting: () => void): void {
  if (typeof data === "object" && data !== null && "t" in data && data.t === "skipWaiting" && "bundle" in data && data.bundle === own) skipWaiting();
}
