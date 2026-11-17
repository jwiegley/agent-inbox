// The harness's own proof, which pairs nothing: the development gateway serves
// the stamped bundle under 6.1's headers, an unpaired browser sees the unpaired
// screen laid out for its width, and the client's routes and no other path
// answer the page (G1, G2, G3 and G8).
import { expect, test } from "./fixtures";
import { readEnv } from "./support/env";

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
  await expect(page.getByTestId("freshness")).toHaveText("Offline");
  expect(await page.evaluate(() => [window.isSecureContext, typeof crypto.subtle.generateKey])).toEqual([true, "function"]);
});

test("every route of the client answers the page, and no other path does", async ({ fresh }) => {
  const page = await fresh.newPage();
  for (const path of ["/stream", "/history", "/fleet", "/health", "/settings", "/pair", "/item/0000000000000000"])
    expect((await page.request.get(path)).status(), path).toBe(200);
  expect((await page.request.get("/nothing")).status()).toBe(401);
});
