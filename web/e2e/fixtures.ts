// The fixtures of every end-to-end spec: the browser's profiles, which are
// persistent contexts on directories of the run's own, and the guard, which
// fails a test whose page broke a rule of the policy, asked another origin for
// anything, or threw.
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { test as base, expect } from "@playwright/test";
import type { BrowserContext, BrowserType, ViewportSize } from "@playwright/test";
import { readEnv } from "./support/env";

export interface Profile { context: BrowserContext; deviceId: string }
export interface Guard { violations: string[]; foreign: string[]; errors: string[] }

// The guard of the test that runs now. A worker runs one test at a time, and
// the worker's own profile outlives each test, so what a context sees goes to
// whichever test is running, and to none between two tests.
let current: Guard | null = null;

// The console messages that count as a violation: the browser's own report of
// a refused load or sink, and the page's line for a digest that differs (C5.1).
const NAMED: readonly string[] = ["Content Security Policy", "Trusted Type", "C5.1:"];
const BINDING = "inboxViolation";

// Every page of `context`, now and later, reports to the guard.
async function watch(context: BrowserContext, origin: string): Promise<void> {
  await context.exposeBinding(BINDING, (_source, directive: string, blocked: string) => {
    current?.violations.push(directive + " " + blocked);
  });
  await context.addInitScript((binding) => {
    document.addEventListener("securitypolicyviolation", (event) => {
      const report: unknown = Reflect.get(window, binding);
      if (typeof report === "function") report(event.violatedDirective, event.blockedURI);
    });
  }, BINDING);
  context.on("console", (message) => {
    const text = message.text();
    if (NAMED.some((name) => text.includes(name))) current?.violations.push(text);
  });
  context.on("request", (request) => {
    if (!URL.canParse(request.url()) || new URL(request.url()).origin !== origin) current?.foreign.push(request.url());
  });
  context.on("weberror", (thrown) => {
    current?.errors.push(String(thrown.error()));
  });
}

interface Opened { context: BrowserContext; close(): Promise<void> }

// A persistent context of the project's browser on a new directory under the
// run's state directory, with the project's viewport and touch, headless, its
// base URL the gateway's origin. `close` closes it and removes the directory.
async function open(browser: BrowserType, use: { viewport?: ViewportSize | null; hasTouch?: boolean }, kind: string): Promise<Opened> {
  const env = readEnv();
  const profiles = join(env.stateDir, "e2e-browsers");
  mkdirSync(profiles, { recursive: true, mode: 0o700 });
  const directory = mkdtempSync(join(profiles, kind + "-"));
  const remove = (): void => rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  try {
    const context = await browser.launchPersistentContext(directory, {
      headless: true, baseURL: env.origin, viewport: use.viewport ?? null, hasTouch: use.hasTouch ?? false,
    });
    try {
      await watch(context, env.origin);
    } catch (error) {
      await context.close();
      throw error;
    }
    return { context, close: async () => { await context.close(); remove(); } };
  } catch (error) {
    remove();
    throw error;
  }
}

export const test = base.extend<{ fresh: BrowserContext; guard: Guard }, { profile: Profile }>({
  // The worker's own profile, which Task 23 pairs once: until then its device id is empty.
  profile: [async ({ playwright, browserName }, use, worker) => {
    const opened = await open(playwright[browserName], worker.project.use, "profile");
    try {
      await use({ context: opened.context, deviceId: "" });
    } finally {
      await opened.close();
    }
  }, { scope: "worker" }],

  // On every test. Whatever is left in one of the three lists fails the test,
  // unless the test emptied the list itself after asserting on it.
  guard: [async ({}, use) => {
    const guard: Guard = { violations: [], foreign: [], errors: [] };
    current = guard;
    try {
      await use(guard);
    } finally {
      current = null;
    }
    expect(guard, "the page broke its policy, asked another origin, or threw").toEqual({ violations: [], foreign: [], errors: [] });
  }, { auto: true }],

  // A new page of the worker's profile. The guard is named so that it is torn down after the page.
  page: async ({ profile, guard }, use) => {
    const page = await profile.context.newPage();
    try {
      await use(page);
    } finally {
      await page.close();
    }
  },

  // A profile of the test's own, unpaired, closed and removed after the test.
  fresh: async ({ playwright, browserName, guard }, use, info) => {
    const opened = await open(playwright[browserName], info.project.use, "fresh");
    try {
      await use(opened.context);
    } finally {
      await opened.close();
    }
  },
});

export { expect };
