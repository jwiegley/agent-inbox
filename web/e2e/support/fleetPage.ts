// What the dashboard's end-to-end tests need beyond W2's harness: the fixture
// fleet changed while a page watches, by `dev-fleet set`, and put back as it
// began; the Fleet opened from the navigation; a row of it found, a session's
// by its title, a conductor's by its name and a topic's by its channel; a
// session's detail opened from its row; the snapshot that hera served a page,
// so that a test holds what is drawn against what was served; every read of
// a pane that a page makes; the browser's own line for an answer of 429; and
// the reads of a pane that hera paced, taken out of the guard and counted.
//
// It stands on support/fleet.ts and support/page.ts as they are and changes
// neither. A test that sets the fleet puts it back in a `finally`
// (restoreFleet): the run has one fleet, which every spec after it reads.
import { expect } from "@playwright/test";
import type { Locator, Page, Request, Response } from "@playwright/test";
import { LIVE_WAIT_MS, takeLines } from "../fixtures";
import type { Guard } from "../fixtures";
import { fleet } from "./fleet";
import { member, openStream } from "./page";

// The browser's own line in the console for an answer of hera's of 429, the
// same in both engines: a device's reads or writes beyond their pace, or an
// address's requests beyond its own. A test that provokes one takes it out
// of the guard with takeLines and says how many there were.
export const TOO_MANY_LINE = "Failed to load resource: the server responded with a status of 429 (Too Many Requests)";

// `dev-fleet set` and `args`, as the gateway's README gives them (its
// development section, step 6): a session's title and its changes, `--remote
// dev-remote reachable=<true or false>`, or `--mail paused=<true or false>`.
// What the command printed, the one line of JSON that says what it wrote. A
// set that the fleet refuses throws what it wrote on its standard error.
export function setFleet(args: string[]): unknown {
  const done = fleet(["set", ...args]);
  if (done.status !== 0) throw new Error("dev-fleet set " + args.join(" ") + " failed: " + done.stderr.trimEnd());
  const written: unknown = JSON.parse(done.stdout);
  return written;
}

// What the dashboard's specs change of the fleet, each as the fleet has it
// at its start: dev-idle at its prompt, dev-remote within reach, and hera's
// mail not paused.
const AS_IT_BEGAN: readonly (readonly string[])[] = [
  ["dev-idle", "status=waiting", "substate=idle-at-empty-prompt", "detail=", "background=none"],
  ["--remote", "dev-remote", "reachable=true"],
  ["--mail", "paused=false"],
];

// The fleet put back as it began, by three sets, each of which writes what
// the fleet already reads where nothing changed it: so it is called in the
// `finally` of every test that sets the fleet, whatever that test changed
// and however far it came. All three are made though one is refused, and
// what was refused is thrown after the last. It waits for nothing: hera
// lists dev-idle again within some 15 s and dev-remote within a minute, and
// reads its mail's pause every five minutes (the gateway's README, step 6).
export function restoreFleet(): void {
  const refused: string[] = [];
  for (const args of AS_IT_BEGAN) {
    try {
      setFleet([...args]);
    } catch (error) {
      refused.push(error instanceof Error ? error.message : String(error));
    }
  }
  if (refused.length > 0) throw new Error("the fixture fleet was not put back: " + refused.join("; "));
}

// The snapshot's path, and a pane's.
const FLEET_PATH = "/v1/fleet";
const PANE_PATH = /^\/v1\/sessions\/[^/]+\/pane$/;

function pathOf(url: string): string {
  return URL.canParse(url) ? new URL(url).pathname : url;
}

// A session's row of a snapshot, as far as a test reads it.
export interface ServedSession {
  id: string;
  title: string | null;
  host: string;
  status: string;
  reason: { text: string };
  last_activity_at: string | null;
}

// For each page that noteFleet was called for: the body of the newest
// snapshot hera served it, as it is being read; null until one came.
const served = new WeakMap<Page, { newest: Promise<unknown> | null }>();

// From now on the answers of `page`'s reads of the snapshot are kept, the
// newest one for lastFleet: only hera's 200s, since a read that is refused
// or cut leaves the page with the snapshot before it. openFleet calls it;
// a test whose page reads the fleet with no Fleet open, as one of the
// inspector does, calls it itself, before the page is loaded. A second call
// for a page adds nothing.
export function noteFleet(page: Page): void {
  if (served.has(page)) return;
  const kept: { newest: Promise<unknown> | null } = { newest: null };
  served.set(page, kept);
  page.on("response", (response: Response) => {
    if (response.request().method() !== "GET" || pathOf(response.url()) !== FLEET_PATH || response.status() !== 200) return;
    const body: Promise<unknown> = response.json();
    // A body that cannot be read is lastFleet's to report, where it is awaited.
    body.catch(() => undefined);
    kept.newest = body;
  });
}

function text(value: unknown, what: string): string {
  if (typeof value !== "string") throw new Error("the snapshot's " + what + " is no text");
  return value;
}

function textOrNull(value: unknown, what: string): string | null {
  return value === null || value === undefined ? null : text(value, what);
}

// The newest snapshot that hera served `page` (GET /v1/fleet), its sessions
// as far as a test reads them, each value as hera sent it: so that a test
// holds what the page draws against the bytes it was served. The page draws
// a snapshot a moment after it arrives, so a test that compares the two
// polls. It throws where noteFleet was never called for the page, where no
// snapshot has come yet, and for a snapshot that is not in C3.7's form.
export async function lastFleet(page: Page): Promise<{ sessions: ServedSession[] }> {
  const kept = served.get(page);
  if (kept === undefined) throw new Error("the page's snapshots are not noted: call openFleet or noteFleet first");
  if (kept.newest === null) throw new Error("hera has served the page no snapshot yet");
  const sessions = member(await kept.newest, "sessions");
  if (!Array.isArray(sessions)) throw new Error("the snapshot holds no sessions");
  return {
    sessions: sessions.map((one: unknown): ServedSession => ({
      id: text(member(one, "id"), "id"),
      title: textOrNull(member(one, "title"), "title"),
      host: text(member(one, "host"), "host"),
      status: text(member(one, "status"), "status"),
      reason: { text: text(member(member(one, "reason"), "text"), "reason.text") },
      last_activity_at: textOrNull(member(one, "last_activity_at"), "last_activity_at"),
    })),
  };
}

// The Fleet, opened as John opens it: the page brought to the stream, live,
// its actions given their time from then on (openStream), with `hold` the
// hold of its writes set first where one is named, since the worker's page
// keeps whatever hold the spec before left it; the navigation's entry
// pressed; and the Fleet awaited until its own line under the freshness
// line names hera's sessions, which it does once the first snapshot is
// drawn. The page's snapshots are noted from before its load (noteFleet).
export async function openFleet(page: Page, hold?: number): Promise<void> {
  noteFleet(page);
  await openStream(page, hold);
  await page.getByTestId("nav-fleet").click();
  await expect(page.getByTestId("fleet-header"), "the Fleet's own line names hera's sessions").toContainText("hera ", { timeout: LIVE_WAIT_MS });
}

// The first row of the Fleet's list whose session's title is exactly
// `title`. A session that needs John stands under Needs you and not under
// its host; a session that a Conductor names is that conductor's row
// (conductorRow) and has a session's row only while it needs John; and a
// session under its host's stopped group has a row only while that group is
// open.
export function sessionRow(page: Page, title: string): Locator {
  const named = page.getByTestId("session-title").and(page.getByText(title, { exact: true }));
  return page.getByTestId("session-row").filter({ has: named }).first();
}

// The row of the conductor `name` under Stewards and conductors, as `director` or `dev-steward`.
export function conductorRow(page: Page, name: string): Locator {
  return page.locator('[data-testid="conductor-row"][data-conductor="' + name + '"]');
}

// The row of the topic whose channel is `channel`, as `dev-fleet`.
export function topicRow(page: Page, channel: string): Locator {
  return page.locator('[data-testid="topic-row"][data-topic="' + channel + '"]');
}

// The detail of the session `title`, opened from its row by the row's own
// control and awaited until it stands for that row's session: the session's
// id. One read of a detail of the device's thirty a minute.
export async function openSession(page: Page, title: string): Promise<string> {
  const row = sessionRow(page, title);
  await expect(row).toBeVisible();
  const id = (await row.getAttribute("data-session")) ?? "";
  await row.getByTestId("row-open").click();
  await expect(page.getByTestId("session-detail")).toHaveAttribute("data-session", id);
  return id;
}

// Every read of a pane (GET /v1/sessions/{id}/pane) that `page` makes from
// now on: `times`, when each was begun, by the test's own clock in
// milliseconds, in order; and `statuses`, what each was answered, in the
// order the answers came. A read that got no answer has a time and no
// status. The two lists are the ones that are filled: a test reads them
// again as often as it likes.
export function paneRequests(page: Page): { times: number[]; statuses: number[] } {
  const seen: { times: number[]; statuses: number[] } = { times: [], statuses: [] };
  const aPaneRead = (request: Request): boolean => request.method() === "GET" && PANE_PATH.test(pathOf(request.url()));
  page.on("request", (request) => {
    if (aPaneRead(request)) seen.times.push(Date.now());
  });
  page.on("response", (response) => {
    if (aPaneRead(response.request())) seen.statuses.push(response.status());
  });
  return seen;
}

// What hera answers a read beyond a device's pace.
const TOO_MANY = 429;

// The reads of a pane that hera answered 429, among what `reads` noted
// (paneRequests, one for each page of the test), taken out of the guard: how
// many there were. hera gives a device one capture of a pane a second, and a
// view that finds the lock `pane` free reads at once, however lately another
// view read (src/core/side/paneLease.ts): a pane opened, or shown again,
// within a second of the last read of any pane is answered 429 once, which
// the page waits out with nothing shown. That is the test's own doing where
// it opens a pane straight after another, so a test that does says how many
// such openings it makes, `most`, and calls this once it has left its last
// pane: there were no more, and the guard held the browser's line for each
// and for no other answer of 429, which then stays and fails the test.
export async function takePacedReads(guard: Guard, reads: readonly { statuses: readonly number[] }[], most: number): Promise<number> {
  const paced = (): number => reads.reduce((sum, one) => sum + one.statuses.filter((status) => status === TOO_MANY).length, 0);
  await expect.poll(() => guard.console.filter((line) => line === TOO_MANY_LINE).length - paced(), "the browser's line for each read of a pane that hera paced, and for no other 429")
    .toBe(0);
  const taken = takeLines(guard, TOO_MANY_LINE);
  expect(taken, "the reads of a pane that hera answered 429").toBeLessThanOrEqual(most);
  return taken;
}
