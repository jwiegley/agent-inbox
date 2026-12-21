// The service worker (the design, 9.2, 9.3 and 10.2; 6.1's P8): the worker's
// events, and nothing else. Each listener only hands its event over to a
// handler of src/sw/handlers.ts, with the worker's own network, cache
// storage, timers and origin, so every rule of 9.2 is the handlers' and the
// rules' (src/sw/rules.ts), where a test reaches it without a browser. A
// push and a click on its card are handed to src/sw/push.ts in the same way,
// with the worker's notifications, the app's badge and its windows.
//
// The worker holds no key and calls nothing of the API. It caches one
// bundle's files, at install, and answers a navigation with the network's
// index whenever hera gives one in time. A new worker waits beside the old
// one until a page asks it, by its own bundle's name, to take over (9.3):
// it does not skip its wait at install, and it takes no page that it did
// not load, so a page loaded before the first worker stays without one
// until its next load. A push shows a card whatever it carries, and nothing
// of it is used before its whole shape was checked (10.2).
//
// The build emits this file as /sw.js, a script of its own that loads no
// other: its files under src/sw/ are built into it. The stamp puts the
// bundle's id where the token stands.
import { activate, install, onMessage, respond } from "./sw/handlers";
import type { SwDeps } from "./sw/handlers";
import { onClick, onPush } from "./sw/push";
import type { ClickDeps, PushDeps } from "./sw/push";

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

// The badge is the app's where the browser has one (the Badging API), and is
// asked for by its name, since the library's types say it is always there.
// The notifications shown are the registration's own, which a push reads to
// take away the cards that its payload names (J261).
const pushDeps: PushDeps = {
  show: (title, options) => self.registration.showNotification(title, options),
  shown: () => self.registration.getNotifications(),
  setBadge: "setAppBadge" in self.navigator ? (count) => self.navigator.setAppBadge(count) : null,
  clearBadge: "clearAppBadge" in self.navigator ? () => self.navigator.clearAppBadge() : null,
};

// Every window of the origin is read, one this worker does not control too:
// a page loaded before the first worker has none until its next load.
const clickDeps: ClickDeps = {
  origin: self.location.origin,
  windows: async () =>
    (await self.clients.matchAll({ type: "window", includeUncontrolled: true })).map((client) => ({
      url: client.url,
      focused: client.focused,
      visible: client.visibilityState === "visible",
      post: (message: unknown) => client.postMessage(message),
      focus: () => client.focus(),
    })),
  open: (path) => self.clients.openWindow(path),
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
  onMessage(event.data, BUNDLE, () => void self.skipWaiting());
});

self.addEventListener("push", (event) => {
  event.waitUntil(onPush(event.data ? event.data.text() : null, pushDeps));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(onClick(event.notification.data, clickDeps));
});
