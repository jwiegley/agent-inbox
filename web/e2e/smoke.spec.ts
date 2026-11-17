// The harness's own proof, which pairs nothing: the development gateway serves
// the stamped bundle under 6.1's headers, an unpaired browser sees the unpaired
// screen laid out for its width, and the client's routes and no other path
// answer the page (G1, G2, G3 and G8). And the proof of the guard that is on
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
