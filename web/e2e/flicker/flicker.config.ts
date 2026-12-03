// The flicker probe's own configuration (John's word of 2026-12-02), and
// the one configuration that names Firefox: the suite's, with one project
// more, Firefox at a desktop's size, which is the browser he uses, and with
// the probe as its one file but in that project (below). The probe is no spec
// of the suite: its name ends in `.probe.ts`, which the suite's
// configuration does not collect, so no whole run and no acceptance run
// meets it. It is run by hand, through the suite's own script, which builds
// the client and names nixpkgs' browsers, Firefox among them:
//
//   AGENT_INBOX_DIALOG_COMMIT=<id> INBOX_FLICKER_OUT=<directory> \
//     sh scripts/e2e.sh -c e2e/flicker/flicker.config.ts --project=firefox-desktop
//
// The global setup and teardown are the suite's: a development gateway and
// the fixture fleet of the run's own, on loopback, and nothing else.
//
// A second probe stands beside it, guard.probe.ts, a measurement of the
// stream's guard against a row that slid under a pointer at rest. A run
// that names no file collects both: each is run by its name, `flicker.probe`
// or `guard.probe`, after the project.
//
// The suite's specs in Firefox. The suite's own configuration names no
// Firefox project, so that a whole run and an acceptance run are what they
// were; this one's Firefox project collects the suite's specs beside the
// probes, and the four other projects the probes alone. A spec is run by
// hand, a file at a time, always named, with the suite's own time for a
// test, which this configuration sets longer for the probes:
//
//   AGENT_INBOX_DIALOG_COMMIT=<id> sh scripts/e2e.sh -c e2e/flicker/flicker.config.ts \
//     --project=firefox-desktop --timeout=120000 e2e/stream.spec.ts
//
// A run of that project that names no file would be every spec and both
// probes. The specs were written for WebKit and Chromium: a case that is red
// in Firefox alone is first a question about the case (two were the case's:
// Firefox writes no line to the console for an answer that is an error,
// which the fixtures' guard writes for it, and it scrolls a list by no more
// than about a page for one turn of the wheel).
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
  testDir: ".",
  testMatch: "*.probe.ts",
  testIgnore: [],
  globalSetup: "../global-setup.ts",
  globalTeardown: "../global-teardown.ts",
  timeout: 480_000,
  projects: [
    ...(suite.projects ?? []),
    {
      name: "firefox-desktop", testDir: "..", testMatch: ["**/*.probe.ts", "**/*.spec.ts"], testIgnore: suite.testIgnore ?? [],
      use: { browserName: "firefox", viewport: { width: 1440, height: 900 }, hasTouch: false },
    },
  ],
});
