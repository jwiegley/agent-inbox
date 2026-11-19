// The service worker of the foundation: it installs, and does nothing else
// (the design, 6.1 P8 and 9.2). The page registers it through the one Trusted
// Types policy (main.tsx), which is what this file is here to prove. Its
// install opens the cache that 9.2 names for this bundle and puts nothing
// into it. It listens for no request, no push and no message, so every
// request of the page goes to the network as if no worker stood there. W5
// replaces it with the worker of 9.2 and 9.3.
//
// It imports nothing: the build emits it as /sw.js, a script of its own that
// loads no other. The stamp puts the bundle's id where the token stands.
export {};
declare const self: ServiceWorkerGlobalScope;

const BUNDLE = "__INBOX_BUNDLE_ID__";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open("inbox-" + BUNDLE));
});
