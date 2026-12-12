// The dashboard's run (the native app's runbook (tag native-final), "Phase
// 2B's dashboard run"), its rows
// 5 to 7, against the fixture fleet, in both engines: what the Fleet shows
// of a fleet that hera no longer reads fresh. A host that cannot be reached
// greys its sessions' rows from the snapshot that says so; hera's mail paused
// shows in the Fleet's own line; and a Fleet left alone ages by the device's
// clock, greys nothing while hera answers, and greys every value once the
// device has read no snapshot for 90 s, under a line that says since when
// (the plan's Review Focus 2). Each test is named for its row. Rows 1 to 4,
// 9, 13, 14 and 17 are fleet.spec.ts's, and rows 8, 10 to 12 and 15
// fleet-detail.spec.ts's.
//
// Row 7's age is one the test sets. Every session of the fixture fleet was
// last active at the one moment the fleet was written, and nothing moves
// that: on a fleet an hour old every age reads in hours, which a minute does
// not move, and a whole run reaches this file with such a fleet in two
// projects at least. So the row reads dev-idle's age alone, of a time the
// test puts into each snapshot on its way to the page, half a minute before
// the test began: it reads the same on a fleet of any age.
//
// The frame's freshness line stays above the Fleet, so what reads `Live` or
// `Offline` is read on `freshness`, and the Fleet's own line under it,
// `fleet-header`, at its start alone (web/README.md, "The dashboard's
// harness").
//
// The run has one fleet, which the four projects use one after another. A
// test that sets the fleet puts it back in a `finally` and then waits until
// the page reads it as it began; row 7 stops the gateway where it stands and
// lets it go on in a `finally`, and waits until the page is live again. The
// one thing this file may leave behind is hera's own reading of its mail's
// pause, which hera makes every five minutes: after row 6's real run, in
// chromium-desktop alone, the Fleet's line may say `mail paused on hera` for
// up to five minutes more. Nothing here types into a pane or opens a chat.
import type { Locator, Page } from "@playwright/test";
import { OLD_AFTER_MS } from "../src/core/side/clock";
import { RECONNECT_AGAIN_MS } from "../src/core/side/fleetModel";
import { expect, LIVE_WAIT_MS, test } from "./fixtures";
import { readEnv } from "./support/env";
import { openFleet, restoreFleet, sessionRow, setFleet } from "./support/fleetPage";
import { pauseGateway, resumeGateway } from "./support/gateway";
import { alter, member, takeCutLines } from "./support/page";

// A session's id, as hera names one (C0.5).
const SESSION_ID = /^[0-9a-f]{8}-\d+$/;
// The fleet's two hosts, and the two sessions of the remote one.
const HERA = "hera", REMOTE = "dev-remote";
const REMOTE_SESSIONS: readonly string[] = ["dev-remote-workflow", "dev-remote-shell"];
// A session of hera's that nothing here sets: row 7 reads its age, of a time the test serves, and its row once the gateway answers again.
const IDLE = "dev-idle";
// How long before row 7 began dev-idle was last active, by the snapshots the test serves: under a minute, so that 70 s more are a later minute.
const ACTIVE_BEFORE_MS = 30_000;
// The status hera gives a session of a host it cannot reach, and the word of that status (C3.8): the test's own, which no file of the client is read for.
const UNREACHABLE = "unreachable", UNREACHABLE_WORD = "Unreachable";
// A row's last line, as C11.10 spells it: what the session said, with its time where the read gave one, or what it does.
const LAST_LINE = /^(said( \d\d:\d\d)? "|doing: )/;
// The Fleet's own line as it begins over a fresh snapshot, and over one the device read more than 90 s ago.
const HEADER_FRESH = /^hera \d+ \u00B7 remotes \d+/;
const HEADER_OLD = /^as of \d\d:\d\d \u00B7 /;
// What the Fleet's own line holds while hera's mail is paused.
const MAIL_PAUSED = "mail paused on " + HERA;

// How long a remote has to read unreachable after its set, and to come back: hera lists a remote once a minute.
const REMOTE_WAIT_MS = 90_000;
// Row 5's whole time: the remote made unreachable and brought back, each within REMOTE_WAIT_MS, the load, and the rows' lines.
const ROW5_MS = 2 * REMOTE_WAIT_MS + 3 * LIVE_WAIT_MS + 60_000;
// How long a snapshot that a test changed on its way has to show, and one that it changes no longer to show as hera
// serves it: the Fleet reads its snapshot every 30 s while it is shown.
const NEXT_SNAPSHOT_MS = 35_000;
// How long a page that hears hera again has to show a snapshot hera made since: the Fleet reads its snapshot at the
// reconnection and once more RECONNECT_AGAIN_MS after it (W7's Task 26), and the tick that makes that read comes
// within a second of its time. Until that task this was the next read at the 30 s, and the wait 35,000.
const SNAPSHOT_WAIT_MS = 10_000;
// How long hera has to read its mail's pause after a set of it: its doctor is read every five minutes.
const DOCTOR_WAIT_MS = 330_000;
// Row 6's whole time in the project that waits for hera's own reading, and in the others.
const ROW6_REAL_MS = 420_000;
const ROW6_MS = 2 * NEXT_SNAPSHOT_MS + 2 * LIVE_WAIT_MS + 30_000;
// Row 7 leaves the Fleet untouched for this long while hera answers: more than a minute, so that an age counted in minutes moves.
const UNTOUCHED_MS = 70_000;
// How long a page has to say that it does not hear hera once the gateway stops: the stream is silent for 45 s before
// the page takes it for lost, and the sync that follows waits 15 s for its answer.
const OFFLINE_WITHIN_MS = 75_000;
// Within how long of the gateway's stop every value is grey: the 90 s of the snapshot's age, counted from a read
// that was made up to 30 s before the stop, and the tick that draws it.
const OLD_WITHIN_MS = OLD_AFTER_MS + 35_000;
// How long a page has to go live once the gateway goes on: the wait it was in, at most 30 s, and the sync.
const LIVE_AGAIN_MS = 60_000;
// Row 7's whole time.
const ROW7_MS = UNTOUCHED_MS + OLD_WITHIN_MS + 2 * LIVE_AGAIN_MS + SNAPSHOT_WAIT_MS + 2 * LIVE_WAIT_MS + 60_000;

// The Fleet's list, and the frame's freshness line above it.
function list(page: Page): Locator {
  return page.getByTestId("fleet");
}
function freshness(page: Page): Locator {
  return page.getByTestId("freshness");
}

// One of the remote's rows as it is drawn, read whole in one look.
interface RemoteRow {
  title: string | null; status: string | null; grey: string | null; word: string | null; reason: string | null; asOf: string | null;
  last: { text: string | null; grey: string | null } | null; lastAsOf: boolean;
}

// In the page: of the session rows `rows`, the row of each session of `titles`, by its title, as it is drawn now; a session with no row is left out.
function remoteRows(rows: Element[], titles: string[]): RemoteRow[] {
  const read: RemoteRow[] = [];
  for (const row of rows) {
    const text = (testid: string): string | null => row.querySelector('[data-testid="' + testid + '"]')?.textContent ?? null;
    const title = text("session-title");
    if (title === null || !titles.includes(title)) continue;
    const last = row.querySelector('[data-testid="session-last"]');
    read.push({
      title, status: row.getAttribute("data-status"), grey: row.getAttribute("data-grey"), word: text("session-word"), reason: text("session-reason"),
      asOf: text("session-as-of"), last: last === null ? null : { text: last.textContent, grey: last.getAttribute("data-grey") },
      lastAsOf: row.querySelector('[data-testid="session-last-as-of"]') !== null,
    });
  }
  return read;
}

// In the page: the age each session's row reads, by the session's id; a row with no age is left out.
function agesDrawn(rows: Element[]): [string, string][] {
  return rows.flatMap((row): [string, string][] => {
    const id = row.getAttribute("data-session"), age = row.querySelector('[data-testid="session-age"]')?.textContent ?? null;
    return id === null || age === null ? [] : [[id, age]];
  });
}

// An age the list counts in minutes, as a number of them: `now` is none and `11m` eleven. Null for an age in hours or days, which a minute does not move, and for no age.
function minutesOf(age: string | null): number | null {
  if (age === null) return null;
  if (age === "now") return 0;
  const minutes = /^(\d+)m$/.exec(age);
  return minutes === null ? null : Number(minutes[1]);
}

// In the page: every row of the Fleet's list, a session's, a conductor's and a topic's, that is not drawn grey, by its test id and what it is of.
function rowsNotGrey(): string[] {
  const rows = document.querySelectorAll('[data-testid="session-row"], [data-testid="conductor-row"], [data-testid="topic-row"]');
  return [...rows].filter((row) => row.getAttribute("data-grey") !== "true").map((row) => {
    const of = row.getAttribute("data-session") ?? row.getAttribute("data-conductor") ?? row.getAttribute("data-topic") ?? "";
    return (row.getAttribute("data-testid") ?? "") + " " + of;
  });
}

// The session rows that are drawn grey though hera reaches their host.
function greyOfAReachableHost(page: Page): Locator {
  return page.locator('[data-testid="session-row"][data-grey="true"]:not([data-status="' + UNREACHABLE + '"])');
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("row5AnUnreachableHostGreysItsRowsAtOnce", async ({ page }) => {
  test.setTimeout(ROW5_MS);
  await openFleet(page);
  // The remote's rows are brought on screen, so that each has its last line before its host goes.
  for (const title of REMOTE_SESSIONS) {
    const row = sessionRow(page, title);
    await row.scrollIntoViewIfNeeded();
    await expect(row.getByTestId("session-last"), "the last line of " + title).toHaveText(LAST_LINE, { timeout: LIVE_WAIT_MS });
  }
  const rows = list(page).getByTestId("session-row");
  try {
    setFleet(["--remote", REMOTE, "reachable=false"]);
    // Both rows read unreachable, and what else they show is read at that same sight: one look at the page.
    let sight: RemoteRow[] = [];
    await expect(async () => {
      sight = await rows.evaluateAll(remoteRows, [...REMOTE_SESSIONS]);
      expect(sight.map((row) => [row.title, row.status])).toEqual(REMOTE_SESSIONS.map((title) => [title, UNREACHABLE]));
    }, "both of the remote's rows read unreachable").toPass({ timeout: REMOTE_WAIT_MS });
    for (const row of sight) {
      const of = row.title ?? "";
      // Grey from the snapshot that says so, under the word and hera's reason as it stands, and as of the host's last listing.
      expect(row.grey, of + ": grey").toBe("true");
      expect(row.word, of).toBe(UNREACHABLE_WORD);
      expect(row.reason, of).toMatch(/^dev-remote unreachable since \d\d:\d\d$/);
      expect(row.asOf, of).toMatch(/^as of \d\d:\d\d$/);
      // Its last line is grey with it, and says no time of its own: the row's one `as of` says it.
      if (row.last === null) continue;
      expect(row.last.grey, of + ": its last line, " + String(row.last.text)).toBe("true");
      expect(row.lastAsOf, of + ": an `as of` of the last line's own").toBe(false);
    }
    await expect(page.getByTestId("fleet-header")).toHaveText(/dev-remote unreachable (now|\d+m)/);
  } finally {
    restoreFleet();
  }
  // Within reach again, neither row is grey: the fleet reads as it began, for the tests after this one.
  await expect(async () => {
    const back = await rows.evaluateAll(remoteRows, [...REMOTE_SESSIONS]);
    expect(back.map((row) => [row.title, row.grey])).toEqual(REMOTE_SESSIONS.map((title) => [title, null]));
  }, "neither of the remote's rows is grey").toPass({ timeout: REMOTE_WAIT_MS });
});

test("row6MailPausedShowsInTheHeader", async ({ page }, info) => {
  const real = info.project.name === "chromium-desktop";
  test.setTimeout(real ? ROW6_REAL_MS : ROW6_MS);
  const header = page.getByTestId("fleet-header");

  // The snapshot as hera serves it, with its first host's mail paused: the Fleet's own line says so.
  const end = await alter(page, "**/v1/fleet", (snapshot) => {
    const hosts = member(snapshot, "hosts");
    const [first, ...others]: unknown[] = Array.isArray(hosts) ? hosts : [];
    if (typeof snapshot !== "object" || snapshot === null || typeof first !== "object" || first === null) return snapshot;
    return { ...snapshot, hosts: [{ ...first, mail_paused: true }, ...others] };
  });
  await openFleet(page);
  await expect(header).toContainText(MAIL_PAUSED, { timeout: NEXT_SNAPSHOT_MS });
  await expect(header).toHaveText(HEADER_FRESH);
  await end();
  if (!real) return;

  // In one project the pause is hera's own: the snapshot reaches the page as hera serves it, and first says nothing of a pause.
  await expect(header).not.toContainText(MAIL_PAUSED, { timeout: NEXT_SNAPSHOT_MS });
  try {
    setFleet(["--mail", "paused=true"]);
    await expect(header).toContainText(MAIL_PAUSED, { timeout: DOCTOR_WAIT_MS });
  } finally {
    // hera reads the pause's end within five minutes, which nothing here waits for.
    restoreFleet();
  }
});

test("row7AQuietFleetAgesAndAStoppedGatewayGreysEverythingAtNinetySeconds", async ({ page, guard }) => {
  test.setTimeout(ROW7_MS);
  // Every snapshot the page is served says that dev-idle was last active at one moment, half a minute before now:
  // the time is made once, here, in the wire's own form, so that each read of the snapshot serves the same one.
  const activeAt = new Date(Date.now() - ACTIVE_BEFORE_MS).toISOString(), idle = { id: "" };
  const end = await alter(page, "**/v1/fleet", (snapshot) => {
    const sessions = member(snapshot, "sessions");
    if (typeof snapshot !== "object" || snapshot === null || !Array.isArray(sessions)) return snapshot;
    const served: unknown[] = sessions;
    if (idle.id === "") idle.id = String(member(served.find((one) => member(one, "title") === IDLE), "id") ?? "");
    return { ...snapshot, sessions: served.map((one) => (typeof one === "object" && one !== null && member(one, "id") === idle.id ? { ...one, last_activity_at: activeAt } : one)) };
  });
  await openFleet(page);
  const rows = list(page).getByTestId("session-row"), header = page.getByTestId("fleet-header");
  await expect(rows.first()).toBeVisible();
  expect(idle.id, "the session whose last activity the test serves").toMatch(SESSION_ID);
  // That session's age, as its row draws it: of the row by its session, and of no other.
  const age = async (): Promise<string | null> => new Map(await rows.evaluateAll(agesDrawn)).get(idle.id) ?? null;
  await expect.poll(async () => minutesOf(await age()), "dev-idle's age is counted in minutes").not.toBeNull();
  const before = await age(), was = minutesOf(before);

  // Left untouched while hera answers: nothing of a host in reach greys, the snapshot is not old, and that age has moved on a minute.
  await page.waitForTimeout(UNTOUCHED_MS);
  await expect(greyOfAReachableHost(page)).toHaveCount(0);
  expect(await list(page).getAttribute("data-old"), "the snapshot is not old while hera answers").toBeNull();
  await expect(header).toHaveText(HEADER_FRESH);
  const after = await age(), is = minutesOf(after);
  expect(was, "dev-idle's age before the wait, a count of minutes: " + String(before)).not.toBeNull();
  expect(is, "dev-idle's age after the wait, a count of minutes: " + String(after)).not.toBeNull();
  expect(is ?? 0, "dev-idle's age reads a later minute than it did: " + String(before) + ", then " + String(after)).toBeGreaterThan(was ?? 0);
  // The route ends before the gateway stops: its handler asks hera itself, and would add its own failures to a section that counts the cut calls.
  await end();

  const pausedAt = Date.now();
  pauseGateway();
  try {
    // The page says that it does not hear hera, on the frame's line, and the rows are still drawn.
    await expect(freshness(page)).toHaveText(/^Offline \u00B7 last synced/, { timeout: OFFLINE_WITHIN_MS });
    expect(await rows.count(), "the session rows drawn while hera is not heard").toBeGreaterThan(0);

    // Once the device has read no snapshot for 90 s every value is grey, and the Fleet's own line says since when.
    await expect(list(page)).toHaveAttribute("data-old", "true", { timeout: Math.max(1, OLD_WITHIN_MS - (Date.now() - pausedAt)) });
    await expect(freshness(page)).toHaveText(/^Offline \u00B7 last synced \d\d:\d\d/);
    await expect(header).toHaveText(HEADER_OLD);
    expect(await page.evaluate(rowsNotGrey), "the rows that are not grey under an old snapshot").toEqual([]);
    expect(await rows.count()).toBeGreaterThan(0);
    // The frame's line says that hera is not heard, once: the list draws no line of its own under it.
    await expect(page.getByTestId("fleet-line")).toHaveCount(0);
  } finally {
    resumeGateway();
  }
  // hera answers again: the page is live, the snapshot is fresh, and a session of hera's is not grey.
  await expect(freshness(page)).toHaveText(/^Live/, { timeout: LIVE_AGAIN_MS });
  await expect(list(page)).not.toHaveAttribute("data-old", "true", { timeout: LIVE_AGAIN_MS });
  await expect(header).toHaveText(HEADER_FRESH);
  // The row is given the time of the page's second read of the snapshot. The gateway that goes on lists hera's
  // sessions again within a second or so, and the page's first read after the stop may be answered before that
  // listing: its rows are then as of the stop, grey by their age, until the page reads again, which it does once
  // more RECONNECT_AGAIN_MS after it heard hera again (W7's Task 26), and no longer only at its 30 s.
  expect(RECONNECT_AGAIN_MS, "the read after a reconnection falls inside the row's wait").toBeLessThan(SNAPSHOT_WAIT_MS);
  await expect(sessionRow(page, IDLE)).not.toHaveAttribute("data-grey", "true", { timeout: SNAPSHOT_WAIT_MS });
  // A stopped gateway cuts no call at the network: the page gives up each call that hera did not answer, at its own
  // time, and an engine writes nothing of a request that its page ended. So the console holds no line of a cut call.
  expect(takeCutLines(guard), "the engine's lines for the calls that hera did not answer").toBe(0);
});
