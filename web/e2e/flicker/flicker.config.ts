// The one configuration that names Firefox (John's word of 2026-12-02): the
// suite's own names no Firefox project, so that a whole run and an
// acceptance run are what they were, and this one has that one project,
// Firefox at a desktop's size, which is the browser he uses, over the
// suite's specs. A spec is run by hand, a file at a time, always named,
// through the suite's own script, which builds the client and names
// nixpkgs' browsers, Firefox among them:
//
//   AGENT_INBOX_DIALOG_COMMIT=<id> sh scripts/e2e.sh -c e2e/flicker/flicker.config.ts \
//     --project=firefox-desktop e2e/stream.spec.ts
//
// The global setup and teardown are the suite's: a development gateway and
// the fixture fleet of the run's own, on loopback, and nothing else.
//
// A run that names no file would be every spec. The specs were written for
// WebKit and Chromium: a case that is red in Firefox alone is first a
// question about the case (two were the case's: Firefox writes no line to
// the console for an answer that is an error, which the fixtures' guard
// writes for it, and it scrolls a list by no more than about a page for one
// turn of the wheel).
//
// Firefox reads its user's own Firefox directory as it starts, and ends with
// `Could not find profile folder` where the run may not open that directory
// (seen 2026-12-02 under macOS's privacy rule, in a session that was not
// given it). A home of the run's own lets it start: CFFIXED_USER_HOME=<an
// empty directory> before the command above, which the other engines do not
// need.
import { defineConfig } from "@playwright/test";
import suite from "../../playwright.config";

export default defineConfig({
  ...suite,
  testDir: "..",
  globalSetup: "../global-setup.ts",
  globalTeardown: "../global-teardown.ts",
  projects: [
    { name: "firefox-desktop", use: { browserName: "firefox", viewport: { width: 1440, height: 900 }, hasTouch: false } },
  ],
});
