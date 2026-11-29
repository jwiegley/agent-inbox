// The harness's own proof, which pairs nothing: the development gateway serves
// the stamped bundle under 6.1's headers, an unpaired browser sees the unpaired
// screen laid out for its width, and the client's routes and no other path
// answer the page (G1, G2, G3 and G8); the page's manifest and its icons are
// the gateway's own files, which an engine reads (9.1). And the proof of the
// guard that is on
// every test (fixtures.ts): a request to another origin, an error thrown in
// the page and an error written to the console are each planted here, found
// in the guard's list, and taken out of it; left there, each fails its test,
// as what is left in a list fails any. The fourth list, `violations`, is
// proved in the same way by policy.spec.ts and by the spike S4.
import { createServer } from "node:http";
import { expect, paced, test } from "./fixtures";
import type { Guard } from "./fixtures";
import { readEnv } from "./support/env";

const CLEAN: Guard = { violations: [], foreign: [], errors: [], console: [] };

// What the planted error says, and the one word that the other origin answers.
const PLANTED = "planted by the smoke test";
const ELSEWHERE = "elsewhere";

// The manifest of the design's 9.1, whole, and the four icons with their sizes: the manifest's three and the touch icon.
const MANIFEST = {
  name: "Agent Inbox", short_name: "Inbox", id: "/", start_url: "/stream", scope: "/", display: "standalone",
  icons: [
    { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ],
};
const ICONS: readonly (readonly [string, number])[] = [
  ["/icons/icon-192.png", 192], ["/icons/icon-512.png", 512], ["/icons/icon-maskable-512.png", 512], ["/icons/apple-touch-icon.png", 180],
];

// Another origin than the gateway's: a server of the test's own on a loopback
// port that the system found free, which answers every request with the one
// word, as plain text. `close` ends it, and whatever connection it still holds.
async function anotherOrigin(): Promise<{ origin: string; close(): Promise<void> }> {
  const server = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
    response.end(ELSEWHERE);
  });
  await new Promise<void>((listening, failed) => {
    server.once("error", failed);
    server.listen(0, "127.0.0.1", listening);
  });
  const close = (): Promise<void> => new Promise((closed) => {
    server.close(() => { closed(); });
    server.closeAllConnections();
  });
  const address = server.address();
  if (address === null || typeof address !== "object") {
    await close();
    throw new Error("no port was given on 127.0.0.1");
  }
  return { origin: "http://127.0.0.1:" + String(address.port), close };
}

test("the gateway serves the stamped bundle under the policy", async ({ fresh }) => {
  const env = readEnv(), page = await fresh.newPage();
  const index = await page.request.get("/");
  expect(index.status()).toBe(200);
  const csp = index.headers()["content-security-policy"] ?? "";
  for (const part of ["default-src 'none'", "script-src 'self'", "connect-src 'self'", "require-trusted-types-for 'script'", "trusted-types inbox"])
    expect(csp, part).toContain(part);
  expect(index.headers()["strict-transport-security"]).toBeUndefined();          // an http origin (E12)
  expect((await (await page.request.get("/build.json")).json()).bundle).toBe(env.bundle);
  const unsigned = await page.request.get("/v1/sync");
  expect([unsigned.status(), (await unsigned.json()).error.code]).toEqual([401, "signature_missing"]);
});

test("an unpaired browser sees the unpaired screen, laid out for its width", async ({ fresh }, info) => {
  const page = await fresh.newPage();
  await page.goto("/");
  await expect(page.getByTestId("unpaired")).toHaveText("This browser is not paired.");
  await expect(page.getByTestId("app")).toHaveAttribute("data-phase", "unpaired");
  await expect(page.getByTestId("app")).toHaveAttribute("data-layout", info.project.name.endsWith("phone") ? "one" : "three");
  // With no pairing in force nothing is offline: the line says that the browser is not paired.
  await expect(page.getByTestId("freshness")).toHaveText("This browser is not paired.");
  expect(await page.evaluate(() => [window.isSecureContext, typeof crypto.subtle.generateKey])).toEqual([true, "function"]);
});

test("every route of the client answers the page, and no other path does", async ({ fresh }) => {
  const page = await fresh.newPage();
  for (const path of ["/stream", "/history", "/fleet", "/health", "/settings", "/pair", "/item/0000000000000000"])
    expect((await page.request.get(path)).status(), path).toBe(200);
  expect((await page.request.get("/nothing")).status()).toBe(401);
});

// 9.1: the page links its manifest and its touch icon, and each is a file of the bundle that the gateway serves
// by a route of its own, with the type of its extension, asked for again each time. What an engine does with
// them is seen too: every icon is decoded by the page as a picture of its size, under the policy, and Chromium
// reads the manifest through the page's own link and finds no fault in it. Whatever the policy refused of this
// would stand in the guard's list and fail the test.
test("the page's manifest and its icons are the gateway's own files, and the engine reads them", async ({ fresh }, info) => {
  const env = readEnv(), page = await fresh.newPage();
  await paced(page);
  await page.goto("/");
  await expect(page.getByTestId("unpaired")).toBeVisible();
  // The three links of the page as it was served, in their order, the tab's icon last (W7's Task 29); the build's
  // own style sheet is the one other.
  const links = await page.locator("head link").evaluateAll((all) => all.map((link) => [link.getAttribute("rel"), link.getAttribute("href")]));
  expect(links.filter(([rel]) => rel !== "stylesheet")).toEqual([["manifest", "/manifest.webmanifest"], ["apple-touch-icon", "/icons/apple-touch-icon.png"],
    ["icon", "/icons/icon-192.png"]]);
  expect(links).toHaveLength(4);

  const served = await page.request.get("/manifest.webmanifest");
  expect([served.status(), served.headers()["content-type"], served.headers()["cache-control"]]).toEqual([200, "application/manifest+json", "no-cache"]);
  const manifest: unknown = JSON.parse(await served.text());
  expect(manifest).toEqual(MANIFEST);
  expect((await (await page.request.get("/build.json")).json()).files).toEqual(expect.arrayContaining(["/manifest.webmanifest", ...ICONS.map(([path]) => path)]));

  for (const [path, size] of ICONS) {
    const icon = await page.request.get(path);
    expect([icon.status(), icon.headers()["content-type"], icon.headers()["cache-control"]], path).toEqual([200, "image/png", "no-cache"]);
    const bytes = await icon.body();
    expect([...bytes.subarray(0, 8)], path).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20), bytes[24], bytes[25]], path).toEqual([size, size, 8, 2]);     // square, RGB, no alpha
    // The engine's own reading of the file, asked for by the page itself: a picture of that size.
    const decoded = await page.evaluate(async (source) => {
      const picture = new Image();
      picture.src = source;
      await picture.decode();
      return [picture.naturalWidth, picture.naturalHeight];
    }, path);
    expect(decoded, path).toEqual([size, size]);
  }

  // Chromium's own reading of the manifest the page links (WebKit's driver offers none): the gateway's file, no fault found.
  if (info.project.name.startsWith("chromium")) {
    const session = await fresh.newCDPSession(page);
    const read = await session.send("Page.getAppManifest");
    await session.detach();
    expect([read.url, read.errors]).toEqual([env.origin + "/manifest.webmanifest", []]);
    expect(JSON.parse(read.data ?? "")).toEqual(MANIFEST);
  }
});

test("the guard holds a request to another origin, and no request to the gateway's", async ({ fresh, guard }) => {
  const page = await fresh.newPage();
  await paced(page);
  await page.goto("/");
  await expect(page.getByTestId("unpaired")).toBeVisible();
  // The plant: a second page of the same profile is sent to the other origin. A page's own load of another
  // origin would not serve: the policy refuses it, and WebKit reports no request for a load that was refused.
  const other = await anotherOrigin();
  try {
    const second = await fresh.newPage();
    await paced(second);
    expect((await second.goto(other.origin + "/"))?.status()).toBe(200);
    await expect(second.locator("body")).toHaveText(ELSEWHERE);
    await second.close();
  } finally {
    await other.close();
  }
  // The one request to the other origin, and none of the page's own to the gateway; the policy had nothing to
  // report of either. The entry is then taken out: left in the list, it fails this test as it fails any.
  expect(guard).toEqual({ violations: [], foreign: [other.origin + "/"], errors: [], console: [] });
  guard.foreign.length = 0;
  expect(guard).toEqual(CLEAN);
});

test("the guard holds an error thrown in a timer of the page", async ({ fresh, guard }) => {
  const page = await fresh.newPage();
  await paced(page);
  await page.goto("/");
  await expect(page.getByTestId("unpaired")).toBeVisible();
  // The plant: thrown in a task of the page's own, so that no one catches it and page.evaluate does not reject with it.
  await page.evaluate((said) => {
    setTimeout(() => { throw new Error(said); }, 0);
  }, PLANTED);
  // The error reaches the guard a moment after its task ran, so it is awaited; the policy had nothing to
  // report of it. The entry is then taken out: left in the list, it fails this test as it fails any.
  await expect.poll(() => guard.errors, "the error as the guard holds it").toEqual(["Error: " + PLANTED]);
  expect(guard).toEqual({ violations: [], foreign: [], errors: ["Error: " + PLANTED], console: [] });
  guard.errors.length = 0;
  expect(guard).toEqual(CLEAN);
});

test("the guard holds an error written to the console, and nothing that is no error", async ({ fresh, guard }) => {
  const page = await fresh.newPage();
  await paced(page);
  await page.goto("/");
  await expect(page.getByTestId("unpaired")).toBeVisible();
  // The plant: the page writes a warning, which is no error, and then an error, twice.
  await page.evaluate((said) => {
    console.warn(said);
    console.error(said + ", once");
    console.error(said + ", twice");
  }, PLANTED);
  // The two errors, in their order, and no warning; the policy had nothing to report of them. The entries
  // are then taken out: left in the list, they fail this test as they fail any.
  await expect.poll(() => guard.console, "the errors as the guard holds them").toEqual([PLANTED + ", once", PLANTED + ", twice"]);
  expect(guard).toEqual({ violations: [], foreign: [], errors: [], console: [PLANTED + ", once", PLANTED + ", twice"] });
  guard.console.length = 0;
  expect(guard).toEqual(CLEAN);
});
