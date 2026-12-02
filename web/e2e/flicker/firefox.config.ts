// The suite's specs in Firefox at a desktop's size, the browser John uses
// (his word of 2026-12-02). The suite's own configuration names no Firefox
// project, so that a whole run and an acceptance run are what they were;
// this one is the suite's with that one project in the place of its four,
// and is run by hand, a file at a time, through the suite's own script:
//
//   CFFIXED_USER_HOME=<an empty directory> AGENT_INBOX_DIALOG_COMMIT=<id> \
//     sh scripts/e2e.sh -c e2e/flicker/firefox.config.ts e2e/stream.spec.ts
//
// (flicker.config.ts says why Firefox wants a home of its own here.) The
// specs were written for WebKit and Chromium: a case that is red here alone
// is first a question about the case.
import { defineConfig } from "@playwright/test";
import suite from "../../playwright.config";

export default defineConfig({
  ...suite,
  testDir: "..",
  globalSetup: "../global-setup.ts",
  globalTeardown: "../global-teardown.ts",
  projects: [{ name: "firefox-desktop", use: { browserName: "firefox", viewport: { width: 1440, height: 900 }, hasTouch: false } }],
});
