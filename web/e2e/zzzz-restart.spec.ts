// A gateway restarted under an open page (the parity pass's Task 39), in the
// last project alone, behind zzzz-notifier.spec.ts: what a page that stays
// open shows while hera is gone and once it is back.
//
// The dashboard run's row 7, its restart (the native app's runbook (tag
// native-final), "Phase 2B's dashboard run"; the gateway's row 6): with the Fleet open, `serve` is
// stopped, and the frame's line reads `Offline`; a session of the fleet is
// set while no gateway runs; `serve` is started again, and the page, which
// was never loaded again, reads `Live` and draws that session as the new
// gateway lists it, though the revision that the new gateway gives its
// snapshot is lower than the one the page held. row7 of fleet-stale.spec.ts
// holds the stop that greys, on a gateway held still where it stands; the
// start of another gateway is this file's.
//
// And the terminal runbook's row of a pairing that outlives a restart, in
// the web's form: aRestartKeepsThePairingAndLeavesOneGateway of
// zzzz-harness.spec.ts holds that the pairing is there after a restart, on a
// page that stood at the build's list meanwhile. Here the page runs the
// client throughout, and what is held is what it showed: its phase, at every
// change of the document, across the restart and across a load after it,
// was never `unpaired`.
//
// A page that runs the client while no gateway listens has its calls
// refused at the socket, and Chromium writes a line to the console for each
// (REFUSED_LINE): three and two of them in the runs of 2026-11-26, and no
// other line, hera answering what is on its way before it stops listening.
// They are the tests' own doing, and each test takes exactly those lines out
// of the guard; a line of anything else stays, and fails its test.
//
// And John's own Reload pressed while no gateway listens (the fast path of
// 2026-12-03: a deploy copies a bundle in and starts the gateway anew within
// a second or two). The page of this file has no service worker, so a load
// made while hera is gone would leave it on the browser's own error: the
// press is drawn waiting, no load is made while nothing listens, and the
// page is loaded, on the bundle that is served, once the gateway that was
// started answers.
//
// The file is one of the specs that restart the run's gateway (README.md,
// "The specs that restart the gateway"): serial, in `chromium-desktop`
// alone. It types nothing and writes nothing to hera; it sets dev-idle and
// puts the fleet back as it began; and it leaves the gateway started, on
// the gateway.toml as it found it, the `serve` of the run's file, with the
// run's first bundle served and the worker's page loaded on it.
import type { APIResponse, Page, Route } from "@playwright/test";
import { expect, LIVE_WAIT_MS, paced, takeLines, test } from "./fixtures";
import { markWindow, openHealth, sameWindow } from "./support/appPage";
import { bundleOf, secondBundle, serveBundle, serveFirstBundle } from "./support/bundle";
import { readEnv } from "./support/env";
import { openFleet, restoreFleet, sessionRow, setFleet } from "./support/fleetPage";
import { live, member, openStream, watch } from "./support/page";
import { restartGateway, runsCommand, startServing, stopServing } from "./support/restart";

test.describe.configure({ mode: "serial" });

test.beforeEach(() => {
  test.skip(test.info().project.name !== "chromium-desktop", "restarts the run's one gateway");
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

// A stop is given 60 s and a start 60 s (support/restart.ts), and the page its waits beside them.
const RESTART_MS = 360_000;
// The session of the fleet that is set while no gateway runs, as it reads at the fleet's start and once it is set.
const IDLE = "dev-idle";
const AT_ITS_PROMPT = "at its prompt";
const WORKING = "Working", TURN_RUNNING = "turn running";
// How long the page has to say that it does not hear hera once `serve` is gone, and to read live and draw the new
// gateway's snapshot once `serve` is back: the row's own times.
const OFFLINE_WITHIN_MS = 50_000;
const LIVE_WITHIN_MS = 60_000;
// How long the fleet has to read as it began once it is put back: hera's next listing, its tick, the frame and the read.
const RESTORED_MS = 60_000;
// By how much the revision of each snapshot is raised on its way to the page before the stop: far past what a
// gateway counts in a run, so that whatever the gateway started anew gives its snapshot is the lower.
const RAISED_BY = 1_000_000;
// The snapshot's path, the glob of its one read, and every opening of the stream.
const FLEET_PATH = "/v1/fleet";
const FLEET_READ = "**" + FLEET_PATH;
const STREAM_PATH = "/v1/stream";
// Chromium's own line in the console for a call that no gateway listened for.
const REFUSED_LINE = "Failed to load resource: net::ERR_CONNECTION_REFUSED";
// How long a live page has to hear of another bundle by its stream alone, hera's keepalive and a margin (C2.4).
const HEARD_WITHIN_MS = 30_000;
// For how long the test leaves the page's Reload waiting with no gateway listening, before it starts one: the gap of a deploy.
const GONE_FOR_MS = 2_000;
// The name, on a page's window, of the list that the recorder of phases keeps.
const PHASES = "inboxE2ePhases";

// The run's gateway started, where the `serve` that the run's file names is not running: for a test that failed between its stop and its start.
async function startIfStopped(): Promise<void> {
  if (!runsCommand(readEnv().servePid, ["serve"])) await startServing();
}

// From now on each snapshot that hera serves `page` reaches it with its revision raised by RAISED_BY (`fleet_rev`),
// the request the page's own, signed, as hera took it. `held()` is the highest revision that the page was so
// served, 0 before the first. A read that finds no gateway is failed as the socket fails it, refused: the route
// stands while the gateway stops, so that no snapshot of the gateway that is stopping reaches the page as hera
// counted it. `end()` ends the route: from then on a snapshot reaches the page as it is served.
async function raisedRevisions(page: Page): Promise<{ held(): number; end(): Promise<void> }> {
  let held = 0;
  const raise = async (route: Route): Promise<void> => {
    let response: APIResponse;
    try {
      response = await route.fetch();
    } catch {
      await route.abort("connectionrefused");
      return;
    }
    let snapshot: unknown;
    try {
      snapshot = response.ok() ? await response.json() : undefined;
    } catch {
      snapshot = undefined;
    }
    const revision = member(snapshot, "fleet_rev");
    if (typeof snapshot !== "object" || snapshot === null || typeof revision !== "number") {
      await route.fulfill({ response });
      return;
    }
    held = Math.max(held, revision + RAISED_BY);
    // The body's length is the changed body's, and it is sent as it is written here (alter of support/page.ts has the same).
    const headers = Object.fromEntries(Object.entries(response.headers()).filter(([name]) => !["content-length", "content-encoding"].includes(name.toLowerCase())));
    await route.fulfill({ status: response.status(), headers, body: JSON.stringify({ ...snapshot, fleet_rev: revision + RAISED_BY }) });
  };
  await page.route(FLEET_READ, raise);
  return { held: () => held, end: () => page.unroute(FLEET_READ, raise) };
}

// The revision of each snapshot that hera serves `page` from now on (GET /v1/fleet, `fleet_rev`), in the order served.
function revisionsServed(page: Page): number[] {
  const served: number[] = [];
  page.on("response", (response) => {
    if (response.request().method() !== "GET" || new URL(response.url()).pathname !== FLEET_PATH || response.status() !== 200) return;
    void response.json().then((body: unknown) => {
      const revision = member(body, "fleet_rev");
      if (typeof revision === "number") served.push(revision);
    }, () => undefined);
  });
  return served;
}

// In the page: every value that `data-phase` of the app's root takes from now on, in order, a value that stands
// already first. The document is read at each of its changes; a value that was replaced before the page's next
// turn is in the change's own record, as the value before it, and is kept from there.
function notePhases(name: string): void {
  const kept: string[] = [];
  Reflect.set(window, name, kept);
  const note = (value: string | null): void => {
    if (value !== null && kept[kept.length - 1] !== value) kept.push(value);
  };
  const root = (within: ParentNode): Element | null => within.querySelector('[data-testid="app"]');
  new MutationObserver((changes) => {
    for (const change of changes) {
      if (change.type === "attributes") note(change.oldValue);
      for (const added of change.addedNodes) {
        if (added instanceof Element) note((added.matches('[data-testid="app"]') ? added : root(added))?.getAttribute("data-phase") ?? null);
      }
    }
    note(root(document)?.getAttribute("data-phase") ?? null);
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-phase"], attributeOldValue: true });
  note(root(document)?.getAttribute("data-phase") ?? null);
}

// What the recorder of phases holds now.
async function phases(page: Page): Promise<string[]> {
  const kept: unknown = await page.evaluate((name): unknown => Reflect.get(window, name), PHASES);
  if (!Array.isArray(kept)) throw new Error("the page records no phases: the recorder is added before they are read");
  return kept.map(String);
}

test("aRestartedGatewayBringsAFreshSnapshot", async ({ page, guard }) => {
  test.setTimeout(RESTART_MS);
  // Until the gateway is gone, each snapshot reaches the page with its revision raised: the page holds a snapshot of
  // a revision that the gateway started anew will not come to.
  const raised = await raisedRevisions(page);
  await openFleet(page);
  const line = page.getByTestId("freshness"), row = sessionRow(page, IDLE);
  await expect(row.getByTestId("session-reason"), "dev-idle as the fleet began").toHaveText(AT_ITS_PROMPT, { timeout: LIVE_WAIT_MS });
  await markWindow(page);
  let since: number[] = [];

  try {
    await stopServing();
    // No gateway runs: from here on a snapshot reaches the page as it is served, and each one served is the new gateway's.
    await raised.end();
    since = revisionsServed(page);
    await expect(line, "the page says that it does not hear hera").toHaveText(/^Offline/, { timeout: OFFLINE_WITHIN_MS });
    // The fleet changes while no gateway runs.
    setFleet([IDLE, "status=running", "substate=running"]);
    await startServing();
    await expect(line, "the page hears the gateway that was started").toHaveText(/^Live/, { timeout: LIVE_WITHIN_MS });
    await expect(row.getByTestId("session-word"), "dev-idle as the new gateway lists it").toHaveText(WORKING, { timeout: LIVE_WITHIN_MS });
    await expect(row.getByTestId("session-reason")).toHaveText(TURN_RUNNING);
    // The snapshot that the page drew is the new gateway's, whose revision is lower than the one the page held, and no document was loaded for it.
    const held = raised.held();
    expect(held, "the revision of the snapshot that the page held at the stop, raised").toBeGreaterThan(RAISED_BY);
    await expect.poll(() => since.length, "the snapshots that the new gateway served the page, each noted once its body is read").toBeGreaterThan(0);
    expect(Math.max(...since), "the new gateway's revisions, " + since.join(", ") + ", against the " + String(held) + " that the page held").toBeLessThan(held);
    expect(await sameWindow(page), "the document is the one that stood before the stop").toBe(true);
  } finally {
    try {
      restoreFleet();
    } finally {
      await raised.end();
      await startIfStopped();
    }
  }
  // The fleet reads as it began again, for the tests after this one.
  await expect(row.getByTestId("session-reason"), "dev-idle, put back").toHaveText(AT_ITS_PROMPT, { timeout: RESTORED_MS });
  // The calls that the page made while no gateway listened were refused at the socket: the test's own doing.
  expect(takeLines(guard, REFUSED_LINE), "the browser's lines for the calls that no gateway listened for").toBeGreaterThan(0);
});

test("aPairedPageNeverReadsUnpairedAcrossARestart", async ({ page, profile, guard }) => {
  test.setTimeout(RESTART_MS);
  const seen = watch(profile.context);
  const streams = (): number => seen.paths("GET").filter((path) => path === STREAM_PATH).length;
  await openStream(page);
  // The page runs the client, paired and live, and is watched from here on.
  await page.evaluate(notePhases, PHASES);
  await markWindow(page);
  const opened = streams();

  await restartGateway();
  // Left as it is, the page opens its stream anew on the gateway that was started and reads live, and its phase has been `paired` throughout.
  const line = page.getByTestId("freshness");
  await expect.poll(async () => ({ phases: await phases(page), streamOpenedAgain: streams() > opened, line: await line.getAttribute("data-state") }),
    { message: "the page across the restart, with no load", timeout: LIVE_WITHIN_MS }).toEqual({ phases: ["paired"], streamOpenedAgain: true, line: "live" });
  expect(await sameWindow(page), "the document is the one that stood before the restart").toBe(true);
  const across = await phases(page);

  // Loaded again, with the recorder in the new document from its first moment: live, the device that was paired, and never unpaired.
  await page.addInitScript(notePhases, PHASES);
  await paced(page);
  await page.reload();
  await live(page);
  await openHealth(page);
  await expect(page.getByTestId("this-device").getByTestId("device-id")).toHaveText(profile.deviceId);
  const loaded = await phases(page);
  expect(loaded[loaded.length - 1], "the phase of the page that was loaded again, of " + loaded.join(", ")).toBe("paired");
  expect([...across, ...loaded], "the phases across the restart and the load").not.toContain("unpaired");
  // A call that the page made while no gateway listened is the test's own doing, however many there were: the
  // gateway is back within seconds, and the page's first try may fall after that.
  takeLines(guard, REFUSED_LINE);
});

// John's Reload pressed while no gateway listens, as it does not for the second or two of a deploy that starts it
// anew: `Update ready` is read, the second bundle being served; `serve` is stopped; the button beside the line is
// pressed, and is drawn waiting; for GONE_FOR_MS the page asks for no document and is the document it was; `serve`
// is started, on the second bundle; and the page is then loaded, once, and is the second bundle's page, live, with
// no update to read. The page has no service worker (this file's profile blocks it), so a load made into the gap
// would have been the browser's own error and no page of the client.
test("hisReloadWhileNoGatewayListensWaitsForOneAndLoadsThePage", async ({ page, guard }) => {
  test.setTimeout(RESTART_MS);
  const env = readEnv(), second = secondBundle();
  await openStream(page);
  await markWindow(page);
  const line = page.getByTestId("freshness"), update = page.getByTestId("freshness-update");
  // Each asking for the page's own document, with when it came.
  const loads: number[] = [];
  const noted = (request: { isNavigationRequest(): boolean; frame(): unknown }): void => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) loads.push(Date.now());
  };
  try {
    // The second bundle served under the page, which is shown and live: it hears by its stream, and reloads for nothing by itself.
    await serveBundle(second.dir);
    await expect(line).toHaveAttribute("data-update", "ready", { timeout: HEARD_WITHIN_MS });
    await expect(update).toBeVisible();
    await stopServing();
    await expect(line, "the page says that it does not hear hera").toHaveText(/^Offline/, { timeout: OFFLINE_WITHIN_MS });
    expect(await sameWindow(page), "the document is the one that stood before the stop").toBe(true);

    page.on("request", noted);
    await update.click();
    await expect(update, "the button is drawn waiting from the press").toHaveAttribute("aria-busy", "true");
    await page.waitForTimeout(GONE_FOR_MS);
    expect(loads, "the documents asked for while no gateway listened").toEqual([]);
    expect(await sameWindow(page), "the document is the one he pressed in").toBe(true);

    const startedAt = Date.now();
    await startServing(second.bundle);
    await expect.poll(() => bundleOf(page).catch(() => null), { message: "the bundle of the page, loaded once hera answered", timeout: LIVE_WITHIN_MS }).toBe(second.bundle);
    expect(loads, "the one document asked for, after the gateway was started").toHaveLength(1);
    expect((loads[0] ?? 0) - startedAt, "how long after the start of the gateway the document was asked for, in ms").toBeGreaterThan(0);
    expect(await sameWindow(page), "the page was loaded again").toBe(false);
    await live(page);
    await expect(line).toHaveAttribute("data-update", "current");
    await expect(update).toHaveCount(0);
  } finally {
    page.off("request", noted);
    // The first bundle's files are put back whether or not a gateway runs to say so, a gateway is started where none runs, and the first bundle is served.
    await serveFirstBundle().catch(() => undefined);
    await startIfStopped();
    await serveFirstBundle();
  }
  // The page is brought back to the first bundle by a load of the test's own, for the specs after this one.
  await paced(page);
  await page.reload();
  await live(page);
  expect(await bundleOf(page)).toBe(env.bundle);
  await expect(line).toHaveAttribute("data-update", "current");
  // The calls that the page made while no gateway listened were refused at the socket: the test's own doing.
  expect(takeLines(guard, REFUSED_LINE), "the browser's lines for the calls that no gateway listened for").toBeGreaterThan(0);
});
