// The installable app as a browser judges it (the design, 9.1), in the two
// Chromium projects: Chromium's own reading of whether the page can be
// installed finds nothing against it. The manifest's fields, the icons'
// bytes and sizes and the index's three links are e2e/smoke.spec.ts's, and the
// two `theme-color` metas e2e/look.spec.ts's (the pre-flight ruling F19);
// this file holds the one thing neither reads, the verdict of the engine
// that offers Install.
//
// That verdict is the whole browser's and not the engine's alone. The
// fixtures' Chromium is Playwright's headless shell, whose DevTools answer
// `Page.getInstallabilityErrors` with an empty list for any page, one that
// links no manifest among them (seen 2026-11-22 with Playwright 1.64.1's
// build: the check lives in the browser's own layer, which the shell lacks).
// So this test launches the other Chromium of the same set of browsers, the
// whole browser, by Playwright's channel `chromium`, headless as every run
// is: it draws nothing on screen and registers as no application of the
// desktop. The profile is the test's own, under the run's state directory,
// and is paired with nothing, since a page is judged for installing by its
// manifest, its icons, its origin and its worker, and by no pairing. The
// guard of the fixtures sees no page of a context that a spec launches, so
// the test holds its page's errors itself: nothing is thrown, and nothing
// that the client's page asks for is refused. A whole browser asks for a
// tab's icon by itself: of a page that links none it asks `/favicon.ico`,
// which the gateway answers 401 as it answers every path it does not serve,
// with a line of the browser's in the console. The client's page links its
// icon (W7's Task 29), so that request is made for the bare page alone,
// the build's list, which is JSON and links nothing; the test takes exactly
// that one and its line, and holds every refusal to the document that asked.
//
// WebKit's driver has no such reading: Add to Home Screen and Add to Dock
// are read on John's own devices, which no headless engine replaces.
//
// The file allows the worker (the pre-flight ruling F20), and its name sorts
// after chat-harness.spec.ts, so that the files that allow one stay each
// project's last group.
//
// What the file types and leaves, in a project: nothing typed, no device
// paired, the fleet and the served bundle as they were.
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { CDPSession } from "@playwright/test";
import { expect, paced, test, UNAUTHORIZED_LINE, WORKER_WAIT_MS } from "./fixtures";
import { readEnv } from "./support/env";
import { readyWithin, workerState } from "./support/worker";

test.use({ pageWorker: "allow" });

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

// A path of the origin that links no manifest and runs nothing of the client: the build's list, which is JSON.
const BARE_PATH = "/build.json";
// Chromium's word for a page that links no manifest (`errorId` of the DevTools' `Page.InstallabilityError`).
const NO_MANIFEST = "no-manifest";
// The path a whole browser asks for by itself, for the tab's icon, where the page links none.
const FAVICON = "/favicon.ico";

// What Chromium holds against installing the page of `session` as it stands, each by its `errorId`.
async function heldAgainst(session: CDPSession): Promise<string[]> {
  const read = await session.send("Page.getInstallabilityErrors");
  return read.installabilityErrors.map((error) => error.errorId);
}

test("chromiumFindsNothingAgainstInstalling", async ({ playwright, browserName }, info) => {
  test.skip(browserName !== "chromium", "the DevTools' reading of installability is Chromium's; WebKit's driver offers none");
  const env = readEnv(), profiles = join(env.stateDir, "e2e-browsers");
  mkdirSync(profiles, { recursive: true, mode: 0o700 });
  const directory = mkdtempSync(join(profiles, "install-"));
  const context = await playwright.chromium.launchPersistentContext(directory, {
    headless: true, channel: "chromium", baseURL: env.origin, viewport: info.project.use.viewport ?? null, hasTouch: info.project.use.hasTouch ?? false,
  });
  try {
    const page = await context.newPage(), thrown: string[] = [], written: string[] = [];
    page.on("pageerror", (error) => { thrown.push(String(error)); });
    page.on("console", (message) => { if (message.type() === "error") written.push(message.text()); });
    // Every request is read from the DevTools themselves, since Playwright reports none for a tab's icon: the
    // path of the document each was made for, by the request's id, and each answer that refuses, as the path of
    // the document that asked and the path asked for. A refusal whose request was not seen has no document.
    const session = await context.newCDPSession(page);
    const askedBy = new Map<string, string>(), refused: [string, string][] = [];
    session.on("Network.requestWillBeSent", (event) => { askedBy.set(event.requestId, new URL(event.documentURL).pathname); });
    session.on("Network.responseReceived", (event) => {
      if (event.response.status >= 400) refused.push([askedBy.get(event.requestId) ?? "", new URL(event.response.url).pathname]);
    });
    await session.send("Network.enable");

    // The reading is no empty one by itself: of a page that links no manifest it says so.
    await paced(page);
    await page.goto(BARE_PATH);
    expect(await heldAgainst(session), "what Chromium holds against a page with no manifest").toContain(NO_MANIFEST);

    // The client's page as a browser that was never paired opens it, at the manifest's `start_url`, under its worker.
    await paced(page);
    await page.goto("/stream");
    await expect(page.getByTestId("unpaired")).toBeVisible();
    expect(await page.evaluate(readyWithin, WORKER_WAIT_MS), "the page's worker became active").toBe(true);
    await paced(page);
    await page.reload();
    await expect(page.getByTestId("unpaired")).toBeVisible();
    expect(await workerState(page)).toEqual({ controlled: true, active: env.origin + "/sw.js", waiting: false });
    expect(await heldAgainst(session), "what Chromium holds against installing the page").toEqual([]);
    // Nothing was thrown, and nothing was refused or written to the console but for the browser's own request
    // for the icon of the bare page, which links none: no request of the client's page was refused.
    expect(thrown, "the errors thrown in the page").toEqual([]);
    expect(refused.filter(([asker]) => asker !== BARE_PATH), "the requests that were refused, the bare page's aside").toEqual([]);
    expect(refused.filter(([, path]) => path !== FAVICON), "the requests that were refused, a tab's icon aside").toEqual([]);
    expect(written.filter((line) => line !== UNAUTHORIZED_LINE), "the errors of the console, the line of a 401 aside").toEqual([]);
    await expect.poll(() => written.length - refused.length, "the lines of a 401 beyond the requests for the bare page's icon that were refused").toBeLessThanOrEqual(0);
  } finally {
    await context.close();
    rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});
