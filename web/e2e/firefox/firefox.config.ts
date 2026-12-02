// The suite in Firefox at a desktop's size (the coordinator's word of
// 2026-12-02: John uses Firefox, and the suite's four projects are of two
// other engines): the suite's own configuration with that one project in
// the place of its four, and the suite's own specs. No whole run and no
// acceptance run meets it: it is run by hand for the specs a change touches,
// through the suite's own script, which builds the client and names nixpkgs'
// browsers, Firefox among them:
//
//   AGENT_INBOX_DIALOG_COMMIT=<id> sh scripts/e2e.sh -c e2e/firefox/firefox.config.ts e2e/stable.spec.ts
//
// The global setup and teardown are the suite's: a development gateway and
// the fixture fleet of the run's own, on loopback, and nothing else. Firefox
// reads its user's own Firefox directory as it starts, and ends with `Could
// not find profile folder` where the run may not open that directory: a home
// of the run's own lets it start, CFFIXED_USER_HOME=<an empty directory>
// before the command above (e2e/flicker/flicker.config.ts says the same).
import { defineConfig } from "@playwright/test";
import suite from "../../playwright.config";

export default defineConfig({
  ...suite,
  testDir: "..",
  globalSetup: "../global-setup.ts",
  globalTeardown: "../global-teardown.ts",
  projects: [{ name: "firefox-desktop", use: { browserName: "firefox", viewport: { width: 1440, height: 900 }, hasTouch: false } }],
});
