// The end-to-end tests (the design's 12.4): Playwright's WebKit and Chromium,
// nixpkgs' builds of them, against a development gateway that the global setup
// starts on a free loopback port. This file holds no port: the port and the
// origin come from readEnv() inside the fixtures. One worker and no
// parallelism, since one gateway serves every test and a test may stop it for
// a while.
import { defineConfig } from "@playwright/test";

const phone = { viewport: { width: 390, height: 844 }, hasTouch: true };
const desktop = { viewport: { width: 1440, height: 900 }, hasTouch: false };

export default defineConfig({
  testDir: "e2e",
  // Spike S5 has a configuration of its own (e2e/spikes/engines.config.ts, by
  // `sh scripts/engines.sh`), with no gateway, and the gallery under
  // e2e/gallery is a test's entry and no spec: this run collects neither.
  testIgnore: ["**/e2e/spikes/s5-css.spec.ts", "**/e2e/gallery/**"],
  globalSetup: "./e2e/global-setup.ts",
  globalTeardown: "./e2e/global-teardown.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  reporter: "list",
  use: { headless: true },
  projects: [
    { name: "webkit-phone", use: { browserName: "webkit", ...phone } },
    { name: "chromium-phone", use: { browserName: "chromium", ...phone } },
    { name: "webkit-desktop", use: { browserName: "webkit", ...desktop } },
    { name: "chromium-desktop", use: { browserName: "chromium", ...desktop } },
  ],
});
