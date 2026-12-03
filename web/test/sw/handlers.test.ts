// The service worker's handlers (the design, 9.2 and 9.3; 6.1's P8; W5's
// Review Focus 1): what install puts, what activate deletes, how a request is
// answered, and the one message that makes a waiting worker take over. The
// worker's cache is one bundle's files, put at install and at no other time,
// and a navigation takes the network's index whenever hera answers in time,
// so an old shell is never served while a newer one can be had.
import { beforeEach, describe, expect, it } from "vitest";
import { activate, install, onMessage, respond } from "../../src/sw/handlers";
import type { SwDeps } from "../../src/sw/handlers";
import { NAVIGATE_TIMEOUT_MS } from "../../src/sw/rules";
import { TestClock } from "../support/clock";
import { FakeCaches, fakeNet, swDeps } from "../support/swFakes";

const O = "https://inbox.vulcan.lan";
const B = "a".repeat(64);
const OTHER = "b".repeat(64);
const INDEX = '<meta name="inbox-bundle" content="' + B + '">';

const json = (o: unknown): Response => new Response(JSON.stringify(o), { status: 200, headers: { "content-type": "application/json" } });
const html = (text: string): Response => new Response(text, { status: 200, headers: { "content-type": "text/html" } });
const good: Record<string, () => Response | Promise<Response>> = {
  "/build.json": () => json({ bundle: B, files: ["/assets/a.js", "/manifest.webmanifest"] }),
  "/": () => html(INDEX),
  "/assets/a.js": () => new Response("a"),
  "/manifest.webmanifest": () => new Response("{}"),
};
const request = (path: string, mode: string) => ({ method: "GET", url: O + path, mode });

let clock: TestClock;
let caches: FakeCaches;
let net: ReturnType<typeof fakeNet>;
let deps: SwDeps;

beforeEach(() => {
  clock = new TestClock();
  caches = new FakeCaches();
  net = fakeNet(good);
  deps = swDeps(clock, { bundle: B, origin: O, caches, fetch: net.fetch });
});

describe("the service worker's handlers (9.2, 9.3)", () => {
  it("installPutsTheBuildsFilesAndTheIndexAndNothingElse", async () => {
    await install(deps);
    expect(await caches.keys()).toEqual(["inbox-" + B]);
    expect(caches.paths("inbox-" + B).sort()).toEqual(["/assets/a.js", "/index.html", "/manifest.webmanifest"]);
    expect(net.asked).toEqual(["/build.json", "/", "/assets/a.js", "/manifest.webmanifest"]);
  });

  // Each file of an install is asked of hera itself: an answer the browser
  // kept from an earlier build is no file of this one.
  it("installAsksForEveryFilePastTheBrowsersOwnStore", async () => {
    const inits: (RequestInit | undefined)[] = [];
    await install({ ...deps, fetch: (url, init) => { inits.push(init); return net.fetch(url, init); } });
    expect(inits).toEqual([{ cache: "no-store" }, { cache: "no-store" }, { cache: "no-store" }, { cache: "no-store" }]);
    // What was put is what the network answered, the index under the cache's own word for it.
    expect(await (await caches.match("/index.html", { cacheName: "inbox-" + B }))?.text()).toBe(INDEX);
    expect(await (await caches.match("/assets/a.js", { cacheName: "inbox-" + B }))?.text()).toBe("a");
  });

  it("anInstallFromAnotherBundlesFilesFails", async () => {      // Review Focus 1
    const others: (typeof good)[] = [{ "/build.json": () => json({ bundle: OTHER, files: [] }) }, { "/": () => html(INDEX.replace(B, OTHER)) },
      { "/assets/a.js": () => new Response("", { status: 404 }) }, { "/build.json": () => json({ bundle: B, files: ["/v1/sync"] }) }];
    for (const routes of others) {
      const caches = new FakeCaches();
      await expect(install(swDeps(clock, { bundle: B, caches, fetch: fakeNet({ ...good, ...routes }).fetch }))).rejects.toThrow();
      expect(await caches.keys()).toEqual([]);                   // nothing was put
    }
  });

  // A build that did not come whole is no build: a list or an index that did
  // not answer 200, a list that is no JSON, and a file the network failed for.
  it("anInstallThatDidNotComeWholePutsNothing", async () => {
    const lost = (path: string): typeof good => Object.fromEntries(Object.entries(good).filter(([key]) => key !== path));
    const broken: (typeof good)[] = [{ ...good, "/build.json": () => new Response("{}", { status: 404 }) }, { ...good, "/build.json": () => html("<p>not a list</p>") },
      { ...good, "/build.json": () => json({ bundle: B, files: ["/assets/a.js", "/sw.js"] }) }, { ...good, "/": () => new Response(INDEX, { status: 502 }) },
      { ...good, "/": () => html("") }, { ...good, "/manifest.webmanifest": () => new Response("{}", { status: 500 }) },
      lost("/build.json"), lost("/"), lost("/manifest.webmanifest")];
    for (const routes of broken) {
      const caches = new FakeCaches();
      await expect(install(swDeps(clock, { bundle: B, caches, fetch: fakeNet(routes).fetch }))).rejects.toThrow();
      expect(await caches.keys()).toEqual([]);
      expect(caches.puts).toBe(0);
    }
  });

  // The cache is one bundle's files whole, or it does not exist: a put the
  // browser refused, as when its storage is full, takes the cache with it.
  it("anInstallWhosePutFailsLeavesNoCache", async () => {
    const full: SwDeps["caches"] = {
      open: async (name) => {
        const cache = await caches.open(name);
        return { put: (key, response) => (key === "/manifest.webmanifest" ? Promise.reject(new DOMException("no room", "QuotaExceededError")) : cache.put(key, response)) };
      },
      match: (key, options) => caches.match(key, options),
      keys: () => caches.keys(),
      delete: (name) => caches.delete(name),
    };
    await expect(install({ ...deps, caches: full })).rejects.toThrow("no room");
    expect(caches.puts).toBeGreaterThan(0);                      // some were put before the one that failed
    expect(await caches.keys()).toEqual([]);
  });

  // The page's own font (the Agenda look's plan, stage 1) is a file of the
  // build like any other: the list names it, install asks hera for it and
  // puts it, and the sheet's request for it is answered from the cache with
  // nothing asked of the network. So a page under the worker has its face
  // without a round trip, which is what lets its start wait for the face.
  it("aFontOfTheBuildIsPutAtInstallAndAnsweredFromTheCache", async () => {
    const font = "/assets/inbox-sans-Bx3k9.woff2";
    const withFont = fakeNet({ ...good, "/build.json": () => json({ bundle: B, files: ["/assets/a.js", font, "/manifest.webmanifest"] }),
      [font]: () => new Response("wOF2", { status: 200, headers: { "content-type": "font/woff2" } }) });
    await install({ ...deps, fetch: withFont.fetch });
    expect(withFont.asked).toEqual(["/build.json", "/", "/assets/a.js", font, "/manifest.webmanifest"]);
    expect(caches.paths("inbox-" + B).sort()).toEqual(["/assets/a.js", font, "/index.html", "/manifest.webmanifest"]);
    const offline = fakeNet({});
    const answer = await respond(request(font, "cors"), { ...deps, fetch: offline.fetch });
    expect([await answer?.text(), answer?.headers.get("content-type")]).toEqual(["wOF2", "font/woff2"]);
    expect(offline.asked).toEqual([]);
  });

  // The fix wave's X12 (m32): the network answers 200 for every handled
  // path, so that each handler has an answer of the network's in hand that
  // it could keep, and keeps none. Before, no handled request here ever got
  // one, and the test could not fail for a worker that kept what it was
  // given: a file of another build, or the last index "for speed".
  it("nothingIsPutIntoTheCacheAfterInstall", async () => {       // P8
    await install(deps); const after = caches.puts;
    const live = fakeNet({ ...good, "/stream": () => html("NEW INDEX"), "/item/0123456789abcdef": () => html("NEWER INDEX"), "/assets/new-9.js": () => new Response("new"),
      "/icons/icon-192.png": () => new Response("png") });
    const answered = new Map<string, string>();
    for (const [path, mode] of [["/v1/sync?after=0", "cors"], ["/v1/stream?after=0", "cors"], ["/assets/a.js", "cors"], ["/assets/new-9.js", "cors"],
      ["/stream", "navigate"], ["/item/0123456789abcdef", "navigate"], ["/build.json", "cors"], ["/sw.js", "cors"], ["/icons/icon-192.png", "no-cors"]] as const) {
      const answer = await respond(request(path, mode), { ...deps, fetch: live.fetch });
      if (answer !== null && answer !== undefined) answered.set(path, await answer.text());
    }
    // Each handled path that the cache does not hold was asked of the network, and answered with what the network gave.
    expect(live.asked).toEqual(["/assets/new-9.js", "/stream", "/item/0123456789abcdef", "/icons/icon-192.png"]);
    expect([...answered]).toEqual([["/assets/a.js", "a"], ["/assets/new-9.js", "new"], ["/stream", "NEW INDEX"], ["/item/0123456789abcdef", "NEWER INDEX"],
      ["/icons/icon-192.png", "png"]]);
    expect(clock.pending).toBe(0);
    expect(caches.puts).toBe(after);
    expect(caches.paths("inbox-" + B).some((p) => p.startsWith("/v1"))).toBe(false);
    expect(caches.paths("inbox-" + B).sort()).toEqual(["/assets/a.js", "/index.html", "/manifest.webmanifest"]);
    expect(await caches.keys()).toEqual(["inbox-" + B]);
    // And the index the cache keeps is still the one install put.
    expect(await (await caches.match("/index.html", { cacheName: "inbox-" + B }))?.text()).toBe(INDEX);
  });

  it("anApiCallAndTheBuildsOwnTwoFilesAreNotAnswered", async () => {
    await install(deps); net.asked.length = 0;
    for (const path of ["/v1/sync?after=0", "/v1/stream?after=0", "/v1/items?state=open", "/sw.js", "/build.json"]) expect(respond(request(path, "cors"), deps), path).toBeNull();
    expect(respond({ method: "POST", url: O + "/v1/presence", mode: "cors" }, deps)).toBeNull();
    expect(respond({ method: "GET", url: "https://evil.example/assets/a.js", mode: "cors" }, deps)).toBeNull();
    expect(net.asked).toEqual([]);                               // and nothing was asked on their behalf
  });

  it("aNavigationTakesTheNetworksIndexOverACachedOne", async () => {      // Review Focus 1: an old shell is never served while hera answers
    await install(deps);
    const newer = fakeNet({ "/stream": () => html("NEW INDEX") });
    expect(await (await respond(request("/stream", "navigate"), { ...deps, fetch: newer.fetch })!).text()).toBe("NEW INDEX");
    expect(newer.asked).toEqual(["/stream"]);                    // the request's own address, which hera answers with the index
    expect(clock.pending).toBe(0);                               // the answer came in time, and its wait was put away
  });

  it("aNavigationFallsBackToTheCachedIndex", async () => {
    await install(deps);
    for (const net of [fakeNet({}), fakeNet({ "/stream": () => new Response("bad gateway", { status: 502 }) }), fakeNet({ "/stream": () => new Promise(() => undefined) })]) {
      const answer = respond(request("/stream", "navigate"), { ...deps, fetch: net.fetch })!;
      await clock.advance(3_000);
      expect(await (await answer).text()).toBe(INDEX);
    }
  });

  // The network has the whole of the time and no more: an answer just inside
  // it is taken, and one a millisecond late finds the cached index served and
  // its own request aborted.
  it("theNetworksIndexHasThreeSecondsAndTheSlowRequestIsAbortedThen", async () => {
    await install(deps);
    expect(NAVIGATE_TIMEOUT_MS).toBe(3_000);
    const signals: (AbortSignal | null | undefined)[] = [];
    const after = (ms: number): SwDeps["fetch"] => (_url, init) => {
      signals.push(init?.signal);
      return new Promise((resolve) => { clock.setTimeout(() => resolve(html("NEW INDEX")), ms); });
    };
    const inTime = respond(request("/stream", "navigate"), { ...deps, fetch: after(2_999) })!;
    await clock.advance(2_999);
    expect(await (await inTime).text()).toBe("NEW INDEX");
    expect(signals[0]?.aborted).toBe(false);
    expect(clock.pending).toBe(0);
    const late = respond(request("/stream", "navigate"), { ...deps, fetch: after(3_001) })!;
    await clock.advance(2_999);
    expect(signals[1]?.aborted).toBe(false);                     // not before the time is up
    await clock.advance(1);
    expect(await (await late).text()).toBe(INDEX);
    expect(signals[1]?.aborted).toBe(true);
  });

  // With no cached index there is nothing to serve in the network's place, so
  // the worker stands aside: the answer is the network's whatever its status,
  // its failure is the failure, and a slow answer is waited for, not cut.
  it("aNavigationWithNoCachedIndexIsWhateverTheNetworkGives", async () => {
    const refused = fakeNet({ "/stream": () => new Response("bad gateway", { status: 502 }) });
    expect((await respond(request("/stream", "navigate"), { ...deps, fetch: refused.fetch })!).status).toBe(502);
    await expect(respond(request("/stream", "navigate"), { ...deps, fetch: fakeNet({}).fetch })!).rejects.toThrow(TypeError);
    const signals: (AbortSignal | null | undefined)[] = [];
    const slow = respond(request("/stream", "navigate"), { ...deps, fetch: (_url, init) => {
      signals.push(init?.signal);
      return new Promise((resolve) => { clock.setTimeout(() => resolve(html("NEW INDEX")), 5_000); });
    } })!;
    await clock.advance(5_000);
    expect(await (await slow).text()).toBe("NEW INDEX");
    expect(signals.map((signal) => signal?.aborted)).toEqual([false]);
    expect(await caches.keys()).toEqual([]);                     // and a request made no cache where none stood
  });

  it("aBuildsFileComesFromTheCacheAndAnotherFromTheNetworkUnkept", async () => {
    await install(deps); net.asked.length = 0;
    await respond(request("/assets/a.js", "cors"), deps); expect(net.asked).toEqual([]);
    const other = fakeNet({ "/assets/b.js": () => new Response("b") });
    expect(await (await respond(request("/assets/b.js", "cors"), { ...deps, fetch: other.fetch })!).text()).toBe("b");
    expect(caches.paths("inbox-" + B)).not.toContain("/assets/b.js");
  });

  // A build's file is kept under its path alone, so a query on the request
  // changes nothing of what answers it; and the answer is the kept file's own.
  it("aBuildsFileIsAnsweredByItsPathAndWithItsOwnBytes", async () => {
    await install(deps); net.asked.length = 0;
    for (const path of ["/assets/a.js", "/assets/a.js?v=1", "/assets/a.js#top", "/assets/../assets/a.js"])
      expect(await (await respond(request(path, "cors"), deps)!).text(), path).toBe("a");
    expect(net.asked).toEqual([]);
    // The index is the cache's own word and no file of the build: asked for by that name, it is the network's.
    expect(respond(request("/index.html", "cors"), deps)).toBeNull();
    // Before any install the same request is the network's, with its query, and no cache is made for it.
    const bare = new FakeCaches();
    const asked = fakeNet({ "/assets/a.js": () => new Response("from hera") });
    expect(await (await respond(request("/assets/a.js?v=1", "cors"), { ...deps, caches: bare, fetch: asked.fetch })!).text()).toBe("from hera");
    expect(await bare.keys()).toEqual([]);
  });

  // The worker never makes a page fail that would have loaded without it: a
  // cache the browser cannot read is as if it held nothing.
  it("aCacheThatCannotBeReadIsAsIfItHeldNothing", async () => {
    await install(deps);
    const unreadable: SwDeps["caches"] = { open: (name) => caches.open(name), match: () => Promise.reject(new DOMException("unreadable", "UnknownError")),
      keys: () => caches.keys(), delete: (name) => caches.delete(name) };
    const hera = fakeNet({ "/assets/a.js": () => new Response("from hera"), "/stream": () => new Response("bad gateway", { status: 502 }) });
    expect(await (await respond(request("/assets/a.js", "cors"), { ...deps, caches: unreadable, fetch: hera.fetch })!).text()).toBe("from hera");
    expect((await respond(request("/stream", "navigate"), { ...deps, caches: unreadable, fetch: hera.fetch })!).status).toBe(502);
  });

  it("activateDeletesEveryCacheThatIsNotThisBundles", async () => {
    await (await caches.open("inbox-" + OTHER)).put("/index.html", new Response("old")); await install(deps); await activate(deps);
    expect(await caches.keys()).toEqual(["inbox-" + B]);
  });

  // Every cache of the origin is the worker's to delete, whatever its name,
  // and its own is left with all it holds.
  it("activateLeavesThisBundlesCacheWholeAndNoOther", async () => {
    await install(deps);
    for (const name of ["inbox-", "inbox-" + B + "0", "INBOX-" + B, "other", B]) await caches.open(name);
    await activate(deps);
    expect(await caches.keys()).toEqual(["inbox-" + B]);
    expect(caches.paths("inbox-" + B).sort()).toEqual(["/assets/a.js", "/index.html", "/manifest.webmanifest"]);
    // A worker whose install put nothing deletes the others all the same, and makes none of its own.
    const bare = new FakeCaches();
    await bare.open("inbox-" + OTHER);
    await activate({ ...deps, caches: bare });
    expect(await bare.keys()).toEqual([]);
  });

  it("onlyTheOneMessageMakesTheWorkerTakeOver", () => {
    let n = 0;
    for (const data of [{ t: "skipWaiting", bundle: B }, { t: "skip", bundle: B }, "skipWaiting", null, { t: "skipWaiting", bundle: B, x: 1 }]) onMessage(data, B, () => n++);
    expect(n).toBe(2);
    for (const data of [undefined, 0, [], ["skipWaiting"], B, { t: ["skipWaiting"], bundle: B }, { T: "skipWaiting", bundle: B }, { t: "SkipWaiting", bundle: B },
      { type: "skipWaiting", bundle: B }, { bundle: B }]) onMessage(data, B, () => n++);
    expect(n).toBe(2);
  });

  // W7's Task 29: the message names the bundle the page means, and a worker
  // takes over only where that is the bundle it was built with. The page
  // cannot tell whose bundle the worker that waits is of; the worker can.
  it("aMessageThatNamesAnotherBundleTakesNothingOver", () => {
    let n = 0;
    for (const bundle of [OTHER, B.toUpperCase(), B + " ", " " + B, B.slice(1), B + "a", "", [B], { bundle: B }, 0, true, null])
      onMessage({ t: "skipWaiting", bundle }, B, () => n++);
    expect(n).toBe(0);
    // The same message is the one for a worker of the bundle it names.
    onMessage({ t: "skipWaiting", bundle: OTHER }, OTHER, () => n++);
    expect(n).toBe(1);
  });

  // What a page of a bundle built before the message named one posts: a
  // worker of this build is not taken over by it.
  it("aMessageWithNoBundleTakesNothingOver", () => {
    let n = 0;
    for (const data of [{ t: "skipWaiting" }, { t: "skipWaiting", bundle: undefined }, { t: "skipWaiting", Bundle: B }, { t: "skipWaiting", b: B }, { t: "skipWaiting", x: 1 }])
      onMessage(data, B, () => n++);
    expect(n).toBe(0);
  });
});

// The stand-ins the cases above lean on, held to what they say of themselves.
describe("the worker's stand-ins", () => {
  it("aPathNoRouteNamesFailsAsAFetchDoesAndAnAbortEndsTheWait", async () => {
    const net = fakeNet({ "/a": () => new Response("a"), "/slow": () => new Promise(() => undefined) });
    expect(await (await net.fetch(O + "/a?x=1")).text()).toBe("a");
    expect(await (await net.fetch("/a")).text()).toBe("a");
    await expect(net.fetch(O + "/b")).rejects.toThrow(TypeError);
    const stop = new AbortController();
    const slow = net.fetch(O + "/slow", { signal: stop.signal });
    stop.abort();
    await expect(slow).rejects.toMatchObject({ name: "AbortError" });
    await expect(net.fetch(O + "/a", { signal: stop.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(net.asked).toEqual(["/a", "/a", "/b", "/slow", "/a"]);
  });

  it("aFakeCacheKeepsWhatWasPutAndCountsEveryPut", async () => {
    const caches = new FakeCaches();
    expect(await caches.match("/a", { cacheName: "one" })).toBeUndefined();
    expect(await caches.keys()).toEqual([]);                     // a look into a cache that is not there makes none
    const one = await caches.open("one");
    await one.put("/a", new Response("a")); await one.put("/a", new Response("A")); await (await caches.open("two")).put("/b", new Response("b"));
    expect(caches.puts).toBe(3);
    expect(caches.paths("one")).toEqual(["/a"]);
    expect(await one.keys()).toEqual(["/a"]);
    expect(caches.paths("none")).toEqual([]);
    expect(await (await one.match("/a"))?.text()).toBe("A");
    expect(await (await caches.match("/a", { cacheName: "one" }))?.text()).toBe("A");   // and what was kept can be read again
    expect(await caches.match("/a", { cacheName: "two" })).toBeUndefined();
    expect(await caches.delete("one")).toBe(true);
    expect(await caches.delete("one")).toBe(false);
    expect(await caches.keys()).toEqual(["two"]);
    expect(swDeps(new TestClock(), {}).origin).toBe(O);
  });
});
