// The proof of what the dashboard's end-to-end tests stand on beyond W2's
// harness (support/fleetPage.ts): the Fleet is opened from the navigation and
// its rows are found, a session's by its title, a conductor's by its name and
// a topic's by its channel; the snapshot hera served the page is read beside
// what the page drew of it; the fixture fleet is changed while the page
// watches, by `dev-fleet set`, and put back as it began; a session's detail
// is opened from its row, and the reads of its pane are noted, each with what
// it was answered; and the browser's own line for an answer of 429 is the one
// this harness names, in both engines, and a read of a pane so answered is
// counted and taken out of the guard.
//
// The run has one fleet, which the four projects use one after another: the
// one change this file makes to it, dev-idle set running, is put back in a
// `finally`, and nothing here types into a pane or opens a chat. The pane it
// opens is read by the worker's device for as long as its screen stands, a
// few seconds, and the screen is left before the test ends.
import { expect, takeLines, test } from "./fixtures";
import { readEnv } from "./support/env";
import {
  conductorRow, lastFleet, openFleet, openSession, paneRequests, restoreFleet, sessionRow, setFleet, takePacedReads, TOO_MANY_LINE, topicRow,
} from "./support/fleetPage";
import { ACT_WAIT_MS, openStream } from "./support/page";

// The fixture session that `dev-fleet set` is tried on (gateway/README.md, "The development gateway", step 6), and its host.
const IDLE = "dev-idle";
const HERA = "hera";
// A fixture session with a pane of its own, whose detail and pane the harness opens.
const PANED = "dev-prose";
// A session's id, as hera names one (C0.5).
const SESSION_ID = /^[0-9a-f]{8}-\d+$/;
// The least the snapshot lists: hera's nineteen sessions and dev-remote's two, an archived one or a missing one allowed for.
const SESSIONS_AT_LEAST = 20;
// A path of the gateway's origin that the last test's own route answers 429: hera is asked nothing.
const REFUSED_PATH = "/e2e-fleet-harness-refused";
// The path of a read of a pane, of a session that is none of hera's, which that route answers 429 too.
const REFUSED_PANE = "/v1/sessions/e2e-fleet-harness/pane";

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("theFleetOpensAndTheHelpersReadIt", async ({ page, guard }) => {
  await openFleet(page);
  // dev-idle stands among hera's rows, or under hera's stopped group where a spec before this one left it stopped.
  const idle = sessionRow(page, IDLE);
  if (!(await idle.isVisible())) await page.locator('[data-testid="stopped-group"][data-host="' + HERA + '"]').click();
  await expect(idle).toBeVisible();
  expect((await lastFleet(page)).sessions.length, "the sessions of the snapshot hera served").toBeGreaterThanOrEqual(SESSIONS_AT_LEAST);
  await expect(conductorRow(page, "director")).toBeVisible();
  await expect(topicRow(page, "dev-fleet")).toBeVisible();
  expect(guard, "the Fleet broke no rule, asked no other origin, threw nothing and wrote no error").toEqual({ violations: [], foreign: [], errors: [], console: [] });
});

test("aSetIsSeenAndPutBack", () => {
  try {
    // What the command printed is the row as it wrote it.
    expect(setFleet([IDLE, "status=running", "substate=running"])).toMatchObject({ status: "running", substate: "running" });
  } finally {
    restoreFleet();
  }
  // Put back once more, the fleet reading so already: nothing is refused.
  restoreFleet();
});

test("aSessionsDetailOpensAndItsPanesReadsAreNoted", async ({ page }) => {
  await openFleet(page);
  const reads = paneRequests(page);
  const id = await openSession(page, PANED);
  expect(id, "the detail stands for the session of the row that was opened").toMatch(SESSION_ID);
  // The detail's own read is of the session and of no pane: nothing is noted for it.
  expect(reads).toEqual({ times: [], statuses: [] });
  // The pane, from the detail's foot: its first read is noted as it is begun, and its answer once it has come.
  const pane = page.getByTestId("pane");
  await page.getByTestId("detail-pane").click();
  await expect(pane).toHaveAttribute("data-session", id);
  await expect.poll(() => reads.statuses[0], { message: "hera's answer to the pane's first read", timeout: ACT_WAIT_MS }).toBe(200);
  expect(reads.times.length, "a read is noted before its answer").toBeGreaterThanOrEqual(reads.statuses.length);
  // The pane is left by its own way back, to the detail under it, so that no read of it runs on.
  await page.getByTestId("pane-back").click();
  await expect(pane).toHaveCount(0);
  await expect(page.getByTestId("session-detail")).toHaveAttribute("data-session", id);
});

// The line is the browser's, for an answer of that status with HTTP's own
// words for it, which hera's answers carry (aiohttp's, as its 403 and its 401
// do). The answer here is the test's own route's: a 429 of hera's would spend
// the address's or the device's allowance for the tests after this one.
test("anAnswerOf429WritesTheLineTheHarnessNames", async ({ page, guard }) => {
  await openStream(page);
  await page.route((url) => url.pathname === REFUSED_PATH, (route) => route.fulfill({ status: 429, contentType: "application/json", body: "{}" }));
  expect(await page.evaluate(async (path) => (await fetch(path)).status, REFUSED_PATH)).toBe(429);
  await expect.poll(() => guard.console, "the browser's line for an answer of 429").toContain(TOO_MANY_LINE);
  expect(takeLines(guard, TOO_MANY_LINE)).toBe(1);

  // A read of a pane so answered is noted with its answer, and takePacedReads takes its line out and says that there was one.
  const reads = paneRequests(page);
  await page.route((url) => url.pathname === REFUSED_PANE, (route) => route.fulfill({ status: 429, contentType: "application/json", body: "{}" }));
  expect(await page.evaluate(async (path) => (await fetch(path)).status, REFUSED_PANE)).toBe(429);
  await expect.poll(() => reads.statuses, "the answer to the read of a pane").toEqual([429]);
  expect(await takePacedReads(guard, [reads], 1)).toBe(1);
  expect(guard.console, "the line was taken out of the guard").toEqual([]);
});
