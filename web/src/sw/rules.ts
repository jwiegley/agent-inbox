// The service worker's rules (the design, 9.2; 6.1's P8): which requests the
// worker answers, and how. 9.2's table is the one function `classify`, and
// its last row is the rule for everything the table does not name: the worker
// does not answer, and the request goes as if no worker stood there. So a
// path nobody thought of is never served from a cache, and neither is any
// request under /v1/, whatever its method, its mode or its spelling: the
// worker holds no response of the API, and the page's reads are never stale.
//
// This file asks for no other module. The page's routes and the form of a
// build's file are written here again, since the worker takes nothing of the
// client but the push payload's check: test/sw/rules.test.ts holds the routes
// to `parseRoute` of core, and the file's form is the stamp's and the
// gateway's (scripts/stamp.mjs, `_file` of the gateway's api/static.py).

// What the worker does with a request: `pass` leaves it to the network
// unanswered; `navigate` answers with the index, the network's when it comes
// within NAVIGATE_TIMEOUT_MS and the cache's otherwise; `cached` answers from
// the cache, and from the network when the cache lacks it.
export type SwRoute = "pass" | "navigate" | "cached";

// The key the index is kept under in the worker's cache. It is the cache's
// own word and no route: the gateway serves the index at `/` and at every
// client route, and a request for this path itself is left to the network.
export const INDEX_KEY = "/index.html";

// How long a navigation waits for the network's index before the cached one
// answers it (9.2).
export const NAVIGATE_TIMEOUT_MS = 3_000;

// The roots of the client's routes, each at the path of its own name, with
// `/`, which is the stream's too; and an item's route, `/item/` and a
// notification tag of 16 lowercase hex digits.
const ROOT_ROUTES: readonly string[] = ["/", "/stream", "/history", "/fleet", "/health", "/settings", "/pair"];
const ITEM_ROUTE = /^\/item\/[0-9a-f]{16}$/;

// The two files that are asked of the network alone: the worker's own script
// and the build's list, each of which must be the newest there is.
const NETWORK_ONLY: readonly string[] = ["/sw.js", "/build.json"];

// A file of the build: the manifest, or a name directly under assets/ or
// icons/, which begins with a letter or a digit and holds at most 128 of
// letters, digits, `.`, `_` and `-`, with nothing after it.
const MANIFEST = "/manifest.webmanifest";
const BUILD_FILE = /^\/(?:assets|icons)\/[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

// Whether `pathname`, a URL's path alone, is a route of the client: a path
// the gateway answers with the index.
export function isClientRoute(pathname: string): boolean {
  return ROOT_ROUTES.includes(pathname) || ITEM_ROUTE.test(pathname);
}

// Whether `pathname` is a file of the build, spelt as the build lists it.
function isBuildFile(pathname: string): boolean {
  return pathname === MANIFEST || BUILD_FILE.test(pathname);
}

// The path of `url` as the URL parser reads it, when it parses and is of
// `origin`; else null. The parser has resolved `.` and `..` by then, so a
// path is judged as the gateway would be asked for it, never as it was spelt.
function pathAt(url: string, origin: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  return parsed.origin === origin ? parsed.pathname : null;
}

// 9.2's table, the first row that holds deciding. `origin` is the worker's
// own. A query and a fragment change no row.
export function classify(request: { method: string; url: string; mode: string }, origin: string): SwRoute {
  if (request.method !== "GET") return "pass";
  const path = pathAt(request.url, origin);
  if (path === null) return "pass";
  if (path === "/v1" || path.startsWith("/v1/")) return "pass";
  if (NETWORK_ONLY.includes(path)) return "pass";
  if (request.mode === "navigate" && isClientRoute(path)) return "navigate";
  return isBuildFile(path) ? "cached" : "pass";
}

// The name of the cache that holds the files of the bundle `bundle`.
export function cacheName(bundle: string): string {
  return "inbox-" + bundle;
}

// The files that `build`, a build.json as parsed, lists for the bundle
// `bundle`: null unless it is an object whose `bundle` is exactly that id and
// whose `files` is an array of strings, each a file of the build spelt as its
// path alone. Such a string is its own path, the parser changing none of its
// characters, so `classify` answers `cached` for a GET of it at the worker's
// origin; a file with a query, a fragment or a `..` is refused here, though a
// request so spelt could be read as a file of the build. One file out of
// form refuses the whole list: an install takes a build whole or not at all.
export function filesOf(build: unknown, bundle: string): string[] | null {
  if (typeof build !== "object" || build === null || !("bundle" in build) || !("files" in build)) return null;
  if (build.bundle !== bundle || !Array.isArray(build.files)) return null;
  const listed: readonly unknown[] = build.files;
  const files: string[] = [];
  for (const file of listed) {
    if (typeof file !== "string" || !isBuildFile(file)) return null;
    files.push(file);
  }
  return files;
}
