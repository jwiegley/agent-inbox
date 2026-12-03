// The service worker's rules (the design, 9.2 and 6.1's P8; W5's Review Focus 1):
// what the worker answers, and that everything else is the network's. The
// classifier is 9.2's table as one function, so each row of the table is a
// case here, and so is every path the table does not name.
import { describe, expect, it } from "vitest";
import { parseRoute } from "../../src/core/app/routes";
import { cacheName, classify, filesOf, INDEX_KEY, isClientRoute, NAVIGATE_TIMEOUT_MS } from "../../src/sw/rules";

const O = "https://inbox.vulcan.lan";
const get = (path: string, mode = "cors") => classify({ method: "GET", url: O + path, mode }, O);
const B = "a".repeat(64);

describe("the service worker's rules (9.2)", () => {
  it("anApiRequestIsNeverHandledWhateverItsShape", () => {       // P8; Review Focus 1
    for (const path of ["/v1/sync?after=0", "/v1/stream?after=9", "/v1/items/qna:2b3b5c56de32", "/v1/history?q=assets", "/v1/push", "/v1", "/v1/", "/v1/assets/a.js",
      "/v1/../v1/sync", "/v1/pair"]) for (const mode of ["cors", "navigate", "same-origin", "no-cors"]) expect(get(path, mode), path + " " + mode).toBe("pass");
    for (const method of ["POST", "PUT", "DELETE", "HEAD", "OPTIONS"])
      for (const path of ["/v1/presence", "/assets/a.js", "/stream"]) expect(classify({ method, url: O + path, mode: "cors" }, O), method + path).toBe("pass");
  });

  it("everyPathTheTableDoesNotNameIsLeftToTheNetwork", () => {
    for (const path of ["/sw.js", "/build.json", "/index.html", "/robots.txt", "/assets/", "/assets/sub/a.js", "/assets/-a.js", "/icons/a.png/x", "/V1/sync",
      "/assets/a.js/..%2F..%2Fv1%2Fsync", "/item/0123456789abcdeg", "/item/0123456789ABCDEF", "/item/", "/pair/x", "/streams"])
      for (const mode of ["cors", "navigate"]) expect(get(path, mode), path + " " + mode).toBe("pass");
    expect(classify({ method: "GET", url: "https://evil.example/assets/a.js", mode: "cors" }, O)).toBe("pass");
    expect(classify({ method: "GET", url: "not a url", mode: "cors" }, O)).toBe("pass");
  });

  it("aNavigationToAClientRouteAndTheBuildsFilesAreTheWorkers", () => {
    for (const path of ["/", "/stream", "/history", "/fleet", "/health", "/settings", "/pair", "/item/0123456789abcdef", "/stream?x=1"])
      expect(get(path, "navigate"), path).toBe("navigate");
    expect(get("/stream", "cors")).toBe("pass");                 // only a navigation is answered with the index
    for (const path of ["/assets/main-Bx3k9.js", "/assets/main-Bx3k9.css", "/icons/icon-192.png", "/manifest.webmanifest", "/assets/a.js?v=1"])
      expect(get(path), path).toBe("cached");
    // The page's own font is a file of the build: the sheet asks for it as it asks for any file of its origin.
    for (const mode of ["cors", "same-origin", "no-cors"]) expect(get("/assets/inbox-sans-Bx3k9.woff2", mode), mode).toBe("cached");
  });

  it("aBuildJsonIsTakenOnlyForThisBundleAndOnlyForFilesOfItsForm", () => {
    expect(filesOf({ bundle: B, files: ["/assets/a.js", "/icons/icon-192.png", "/manifest.webmanifest"] }, B)).toEqual(["/assets/a.js", "/icons/icon-192.png", "/manifest.webmanifest"]);
    expect(filesOf({ bundle: B, files: ["/assets/a.js", "/assets/inbox-sans-Bx3k9.woff2"] }, B)).toEqual(["/assets/a.js", "/assets/inbox-sans-Bx3k9.woff2"]);
    for (const bad of [{ bundle: "b".repeat(64), files: [] }, { bundle: B, files: ["/v1/sync"] }, { bundle: B, files: ["/sw.js"] }, { bundle: B, files: ["https://evil.example/a.js"] },
      { bundle: B, files: "x" }, { bundle: B }, null, "x", []]) expect(filesOf(bad, B), JSON.stringify(bad)).toBeNull();
    expect(cacheName(B)).toBe("inbox-" + B);
  });

  // A path that reaches the API only once the parser has read it is the API's
  // all the same, and one that spells the API's prefix in other characters is
  // a path the table does not name: neither is ever the worker's.
  it("aPathIsJudgedAsTheParserReadsItAndNeverAsItWasSpelt", () => {
    for (const path of ["/assets/../v1/sync", "/assets/%2e%2e/v1/sync", "/icons/..%2f../v1/sync", "/assets\\..\\v1\\sync", "/./v1/sync", "/v1\\sync",
      "/v1%2Fsync", "/%76%31/sync", "//v1/sync", "/v1;x", "/v1x", "/v10/sync"])
      for (const mode of ["cors", "navigate"]) expect(get(path, mode), path + " " + mode).toBe("pass");
    expect(get("/assets/../assets/a.js")).toBe("cached");        // the parser's path is /assets/a.js
    expect(get("/assets/a.js#v1/")).toBe("cached");              // a fragment is no part of the path
    expect(get("/stream#/v1/", "navigate")).toBe("navigate");
  });

  it("onlyAGetOfTheWorkersOwnOriginIsEverAnswered", () => {
    for (const url of ["http://inbox.vulcan.lan/assets/a.js", "https://inbox.vulcan.lan:8443/assets/a.js", "https://inbox.vulcan.lan.evil.example/assets/a.js",
      "https://inbox.vulcan.lan@evil.example/assets/a.js", "https://evil.example/stream", "//evil.example/assets/a.js", "/assets/a.js", "", "blob:" + O + "/assets/a.js", "data:text/plain,/assets/a.js"])
      for (const mode of ["cors", "navigate"]) expect(classify({ method: "GET", url, mode }, O), url + " " + mode).toBe("pass");
    expect(classify({ method: "GET", url: "https://inbox.vulcan.lan:443/assets/a.js", mode: "cors" }, O)).toBe("cached");   // the same origin, spelt with its port
    for (const method of ["get", "Get", "", "GET "])
      for (const path of ["/assets/a.js", "/stream"]) expect(classify({ method, url: O + path, mode: "navigate" }, O), method + path).toBe("pass");
  });

  it("aBuildFilesNameIsOfTheBuildsFormAndStandsDirectlyUnderItsDirectory", () => {
    const longest = "a".repeat(124) + ".png";
    expect(longest).toHaveLength(128);
    for (const path of ["/assets/" + longest, "/icons/" + longest, "/assets/0.js", "/assets/A_b-c.d.js", "/icons/a"]) expect(get(path), path).toBe("cached");
    for (const path of ["/assets/a" + longest, "/assets/.a.js", "/assets/_a.js", "/assets/a b.js", "/assets/a%20b.js", "/assets/a.js/", "/assets", "/icons", "/icons/",
      "/Assets/a.js", "/manifest.webmanifest/", "/manifest.webmanifest.map", "/icons/manifest.webmanifest/x", "/public/manifest.webmanifest"])
      expect(get(path), path).toBe("pass");
  });

  // The worker may not import the page's routes (P8: nothing of the client but
  // the push payload's check), so it holds a copy of their form, and this
  // holds the copy to the page's own rule.
  it("aClientRouteIsWhatThePagesOwnRoutesTakeAndNothingElse", () => {
    const routes = ["/", "/stream", "/history", "/fleet", "/health", "/settings", "/pair", "/item/0123456789abcdef"];
    for (const path of routes) expect(isClientRoute(path), path).toBe(true);
    const others = ["", "stream", "/stream/", "/Stream", "//stream", "/stream?x=1", "/stream#x", "/streams", "/item", "/item/", "/item/0123456789abcde", "/item/0123456789abcdef0",
      "/item/0123456789abcdeg", "/item/0123456789ABCDEF", "/item/0123456789abcdef/", "/item/0123456789abcdef\n", "/pair/x", "/index.html", "/v1", "/v1/sync", "/sw.js",
      "/assets/a.js", "/manifest.webmanifest", "/review", "/palette", "/chat", "/session", "/inbox"];
    for (const path of others) expect(isClientRoute(path), path).toBe(false);
    for (const path of [...routes, ...others]) expect(isClientRoute(path), path).toBe(parseRoute(path) !== null);
  });

  // build.json lists paths as the stamp wrote them: a file spelt any other way
  // is no file of the build, though a request so spelt would be read as one.
  it("aBuildJsonsFilesAreSpeltAsTheirPathsAlone", () => {
    for (const file of ["/assets/a.js?v=1", "/assets/a.js#x", "/assets/../assets/a.js", "/assets/a.js ", " /assets/a.js", "assets/a.js", "//assets/a.js", "/index.html", "/build.json",
      "/stream", "/", "", "/v1/assets/a.js", "/assets/a.js/..%2F..%2Fv1%2Fsync", "//evil.example/assets/a.js", "\\\\evil.example\\assets\\a.js", O + "/assets/a.js"])
      expect(filesOf({ bundle: B, files: ["/assets/a.js", file] }, B), file).toBeNull();
    for (const file of [1, null, ["/assets/a.js"], { path: "/assets/a.js" }, true]) expect(filesOf({ bundle: B, files: ["/assets/a.js", file] }, B), JSON.stringify(file)).toBeNull();
    for (const build of [{ bundle: B.toUpperCase(), files: ["/assets/a.js"] }, { bundle: B + " ", files: ["/assets/a.js"] }, { bundle: [B], files: ["/assets/a.js"] },
      { bundle: null, files: ["/assets/a.js"] }, { files: ["/assets/a.js"] }, { bundle: B, files: { 0: "/assets/a.js", length: 1 } }, { bundle: B, files: null }, 7, true, undefined])
      expect(filesOf(build, B), JSON.stringify(build)).toBeNull();
    expect(filesOf({ bundle: B, files: [] }, B)).toEqual([]);
    expect(filesOf({ bundle: B, files: ["/assets/a.js"], extra: 1 }, B)).toEqual(["/assets/a.js"]);
    // Every file it takes is one the classifier answers from the cache.
    for (const file of filesOf({ bundle: B, files: ["/assets/main-Bx3k9.js", "/icons/apple-touch-icon.png", "/manifest.webmanifest"] }, B) ?? ["/none"]) expect(get(file), file).toBe("cached");
  });

  it("theIndexIsKeptUnderOneKeyThatIsNoRouteAndANavigationWaitsThreeSeconds", () => {
    expect(INDEX_KEY).toBe("/index.html");
    expect(NAVIGATE_TIMEOUT_MS).toBe(3000);
    for (const mode of ["cors", "navigate"]) expect(get(INDEX_KEY, mode), mode).toBe("pass");   // the gateway has no such route: the key is the cache's alone
  });
});
