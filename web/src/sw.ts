// The service worker (the design, 9.2 and 9.3; 6.1's P8): the worker's
// events, and nothing else. Each listener only hands its event over to a
// handler of src/sw/handlers.ts, with the worker's own network, cache
// storage, timers and origin, so every rule of 9.2 is the handlers' and the
// rules' (src/sw/rules.ts), where a test reaches it without a browser.
//
// The worker holds no key and calls nothing of the API. It caches one
// bundle's files, at install, and answers a navigation with the network's
// index whenever hera gives one in time. A new worker waits beside the old
// one until the page tells it to take over (9.3): it does not skip its wait
// at install, and it takes no page that it did not load, so a page loaded
// before the first worker stays without one until its next load.
//
// The build emits this file as /sw.js, a script of its own that loads no
// other: its files under src/sw/ are built into it. The stamp puts the
// bundle's id where the token stands.
import { activate, install, onMessage, respond } from "./sw/handlers";
import type { SwDeps } from "./sw/handlers";

export {};
declare const self: ServiceWorkerGlobalScope;

const BUNDLE = "__INBOX_BUNDLE_ID__";

const deps: SwDeps = {
  bundle: BUNDLE,
  origin: self.location.origin,
  fetch: (url, init) => self.fetch(url, init),
  caches: self.caches,
  setTimeout: (fn, ms) => self.setTimeout(fn, ms),
  clearTimeout: (id) => {
    if (typeof id === "number") self.clearTimeout(id);
  },
};

self.addEventListener("install", (event) => {
  event.waitUntil(install(deps));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(activate(deps));
});

self.addEventListener("fetch", (event) => {
  const answer = respond(event.request, deps);
  if (answer !== null) event.respondWith(answer);
});

self.addEventListener("message", (event) => {
  onMessage(event.data, () => void self.skipWaiting());
});
