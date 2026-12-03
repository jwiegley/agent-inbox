// The dashboard on a wide window (S11; the design's section 8; row 16 of
// app/README.md's "Phase 2B's dashboard run"), against the fixture fleet, in
// both engines: the Fleet beside its detail with a keyboard, and the
// inspector, the fourth pane of a wide window. The sidebar's four entries
// under Fleet; J, K, Return and O over the list's rows, a held key moving one
// row; the table's three sorts, the one by last activity held to the exact
// order of times the test itself serves; P, Escape and C on the session John
// reads. C on the list's selected row, which acts only on a row John sees,
// and on the row that has the focus; Escape in the search, which is the
// search's own until the field is left. And the inspector, which I shows and
// hides, offered from a window 1,436 CSS pixels wide: it follows the
// selected item, asks hera only for the session its selection rested on,
// draws no pane that the detail already shows, and keeps the arrows for its
// pane's box while that box has the focus. A phone has neither the inspector
// nor a sort, which this file's last test holds in the phone projects, where
// it is the only one that runs. And, since W7's Task 25, I beside a chat,
// which turns the inspector's switch while no field has the focus and is a
// letter in the composer.
//
// The native row's Cmd-3 is G then F, a later plan's: `nav-fleet` stands for
// it here. Its "Fleet in a window of its own" is a second tab, which
// pane.spec.ts opens.
//
// The run has one fleet, which the four projects use one after another.
// Nothing here types into a pane or sets the fleet. What stays standing is
// the chat of dev-prose, which row 16, the inspector's two tests and the
// test of C open, or open again, and write nothing into; the chat of
// conductor-dev-ops, which the test of C opens as row 13 of fleet.spec.ts
// does; and dev-menu's open menu.
import type { Locator, Page, TestInfo } from "@playwright/test";
import { INSPECTOR_REST_MS } from "../src/core/side/inspector";
import { PANE_EVERY_MS } from "../src/core/side/pane";
import { expect, LIVE_WAIT_MS, test } from "./fixtures";
import { readEnv } from "./support/env";
import { MENU_OPEN, openForm } from "./support/fleet";
import { lastFleet, noteFleet, openFleet, openSession, paneRequests, sessionRow } from "./support/fleetPage";
import {
  ACT_WAIT_MS, alter, backToTheStream, member, openItem, openStream, question, ROW_WAIT_MS, rowOf, SETTLE_MS, waitedOut, watch, WRITE_ID, WRITE_WAIT_MS,
} from "./support/page";

// The nine words of C3.8, each by the status hera serves: the test's own table, which no file of the client is read for.
const WORDS: Readonly<Record<string, string>> = {
  unreachable: "Unreachable", needs_you: "Needs you", error: "Error", limited: "Limited", paused: "Paused", stale: "Stale", working: "Working",
  idle: "Idle", stopped: "Stopped",
};
// C3.8's precedence, the most urgent status first, as the table sorts by it: `stopped` stands last, and a status
// outside the nine takes the place before it, after `idle` (C3.7). The test's own table.
const BEFORE_THE_UNKNOWN: readonly string[] = ["unreachable", "needs_you", "error", "limited", "paused", "stale", "working", "idle"];
const STOPPED = "stopped";
// The sidebar's four entries under Fleet, each by its test id and its words (C11.10).
const NAV: readonly (readonly [string, string])[] = [
  ["fleet-nav-needs", "Needs you"], ["fleet-nav-conductors", "Stewards and conductors"], ["fleet-nav-topics", "Topics"], ["fleet-nav-hosts", "Hosts"],
];
// The fixture sessions these tests read, each by its title: one whose pane and chat row 16 opens, one that asks a
// question, and a second whose chat the dashboard's run opens already (row 13 of fleet.spec.ts).
const PROSE = "dev-prose", MENU = "dev-menu", OPS = "conductor-dev-ops";
// A session's id, as hera names one (C0.5), and the path of the read of one session's detail (C3.7).
const SESSION_ID = /^[0-9a-f]{8}-\d+$/;
const DETAIL_PATH = /^\/v1\/sessions\/([^/]+)$/;

// What hera answers a read it serves.
const SERVED = 200;

const DESKTOP_ONLY = "the desktop projects: a wide window and a keyboard";
const PHONE_ONLY = "the phone projects: one column";
// How many automatic repeats of a held key the test makes.
const HELD_REPEATS = 4;
// Row 16's whole time, and the inspector's test's: each loads the page, waits for the fleet's rows and watches a pane.
const ROW16_MS = 240_000;
const INSPECTOR_MS = 300_000;
// How often J is pressed over the stream, and how long after each press the next is made: a hand's quick pace,
// three presses within 600 ms. It is long enough that an inspector which asked hera at each move of the selection
// would have asked for a session it only passed, and well inside the second the selection must rest.
const PRESSES = 3;
const BETWEEN_PRESSES_MS = 250;
// Within how long of an item's opening the inspector reads its session's word and reason: the selection's second
// of rest, then the snapshot's read and the detail's.
const INSPECTED_WITHIN_MS = 4_000;
// How long the page is watched for its reads of a pane while the detail shows the pane the inspector showed, and
// how many one view makes meanwhile: one each 2 s and the time hera takes to answer it. Two views would make twice
// as many. The detail's view found the lock free a moment after the inspector's let it go, and waits what is left
// of the hand-over before its first read, which is one of them.
const PANE_WATCH_MS = 4 * PANE_EVERY_MS;
const PANE_READS_LEAST = 3, PANE_READS_MOST = 5;
// Two windows that are not offered the inspector: one of the two-pane layout, under 1,100 CSS pixels; and one of
// three panes that is a pixel narrower than the 1,436 from which the detail keeps its 28rem beside the inspector
// (INSPECTOR_FROM_EM of src/core/side/inspector.ts). The desktop projects' own window, 1,440 wide, is offered it.
const NOT_OFFERED: readonly { width: number; height: number; layout: string }[] = [
  { width: 900, height: 900, layout: "two" }, { width: 1_435, height: 900, layout: "three" },
];
// A window short enough that the Fleet's list is taller than its box, and a pane's text than the inspector's box, in CSS pixels.
const SHORT_WINDOW_PX = 480;
// By how many CSS pixels, at the least, a pane's text is taller than its box where the box is said to scroll: a
// height is a fraction on a scaled screen, and its rounding is no overflow.
const TALLER_BY_PX = 2;
// A minute, between the times of last activity the sort's test serves.
const MINUTE_MS = 60_000;
// The name, on a page's `window`, of what the recorder of the inspected session keeps.
const INSPECTED = "e2eInspectedSteps";
// And the name under which it keeps what the inspector showed in the drawing that opened an item.
const OPENED = "e2eInspectedAtTheOpen";

function isPhone(info: TestInfo): boolean {
  return info.project.name.endsWith("-phone");
}

// What the entry in front holds.
function state(page: Page): Promise<unknown> {
  return page.evaluate((): unknown => history.state);
}

// The section of the Fleet's list whose `data-section` is `key`, as `topics` or `host:hera`.
function section(page: Page, key: string): Locator {
  return page.locator('[data-testid="fleet-section"][data-section="' + key + '"]');
}

// The rows of the Fleet's list that open something, each of which names what it opens (`data-row`).
function rowsDrawn(page: Page): Locator {
  return page.locator('[data-testid="fleet"] tr[data-row]');
}

// In the page: what the rows `rows` open, each once, in the list's order: a
// row that the list draws twice, as a director's session that needs John, is
// one row to the keys, at its first place.
function namedOnce(rows: Element[]): string[] {
  return [...new Set(rows.map((row) => row.getAttribute("data-row") ?? ""))];
}

// The rows the keys move over, top to bottom, each by what it opens.
function keyRows(page: Page): Promise<string[]> {
  return rowsDrawn(page).evaluateAll(namedOnce);
}

// The list's one selected row is the row that opens `row`.
async function selected(page: Page, row: string): Promise<void> {
  await expect.poll(() => page.locator('[data-testid="fleet"] tr[data-row][data-selected="true"]').evaluateAll(namedOnce), "the selected row").toEqual([row]);
}

// The screen that the row `row` opens, as it stands in the detail: a session's detail, a steward's or a topic.
function detailOf(page: Page, row: string): Locator {
  const colon = row.indexOf(":"), kind = row.slice(0, colon), of = row.slice(colon + 1);
  switch (kind) {
    case "session": return page.locator('[data-testid="session-detail"][data-session="' + of + '"]');
    case "steward": return page.locator('[data-testid="steward-detail"][data-steward="' + of + '"]');
    case "topic": return page.locator('[data-testid="topic-screen"][data-topic="' + of + '"]');
    default: throw new Error("a row of the Fleet's list that opens nothing the test knows: " + row);
  }
}

// Every screen a row of the Fleet's list opens, whichever stands.
function anyDetail(page: Page): Locator {
  return page.locator('[data-testid="session-detail"], [data-testid="steward-detail"], [data-testid="topic-screen"]');
}

// Where a status stands in the order by status.
function rankOf(status: string): number {
  if (status === STOPPED) return BEFORE_THE_UNKNOWN.length + 1;
  const place = BEFORE_THE_UNKNOWN.indexOf(status);
  return place < 0 ? BEFORE_THE_UNKNOWN.length : place;
}

// The sessions `ids` by the last activity `served` names for each, the newest first and those with none last: the
// order the table's sort by last activity owes. The times a test compares by it are all apart.
function newestFirst(ids: readonly string[], served: ReadonlyMap<string, string | null>): string[] {
  const at = (id: string): number => {
    const time = served.get(id) ?? null;
    return time === null ? Number.NEGATIVE_INFINITY : Date.parse(time);
  };
  return [...ids].sort((a, b) => at(b) - at(a));
}

// From now on every snapshot `page` is served gives each of its sessions a
// last activity of the test's own, in the wire's form, a minute apart, and
// none to exactly one session: each session's is made when it is first seen
// and is the same at every later read. The order of the times is not the
// served one: the sessions at the odd places of the first snapshot are the
// newest, in their order, and those at the even places follow from the last
// to the first. The one with none is the first that no Conductor names and
// that neither needs John nor is stopped: it has a row of its own in the
// run, and stands last by neither of the other two sorts. What is given
// back: the session with none, and the function that ends the route.
async function activityApart(page: Page): Promise<{ none: () => string; end: () => Promise<void> }> {
  const newest = Date.now() - MINUTE_MS, times = new Map<string, string | null>(), without = { id: "" };
  const end = await alter(page, "**/v1/fleet", (snapshot) => {
    const sessions = member(snapshot, "sessions"), conductors = member(snapshot, "conductors");
    if (typeof snapshot !== "object" || snapshot === null || !Array.isArray(sessions)) return snapshot;
    const served: unknown[] = sessions, named = new Set((Array.isArray(conductors) ? conductors : []).map((one: unknown) => member(one, "session_id")));
    const ids = served.map((one) => String(member(one, "id")));
    const places = [...ids.filter((_, at) => at % 2 === 1), ...ids.filter((_, at) => at % 2 === 0).reverse()];
    if (without.id === "") {
      const free = served.find((one) => !named.has(member(one, "id")) && member(one, "status") !== "needs_you" && member(one, "status") !== STOPPED);
      without.id = String(member(free, "id") ?? "");
    }
    for (const id of places) if (!times.has(id)) times.set(id, id === without.id ? null : new Date(newest - times.size * MINUTE_MS).toISOString());
    return { ...snapshot, sessions: served.map((one) => (typeof one === "object" && one !== null ? { ...one, last_activity_at: times.get(String(member(one, "id"))) ?? null } : one)) };
  });
  return { none: () => without.id, end };
}

// The Fleet's list scrolled, by its own scroller, as far from the row `row` as it goes: to its top, or else to its foot.
function scrolledAwayFrom(row: Element): void {
  const scroller = row.closest(".scroll");
  if (scroller === null) throw new Error("the row stands in no scroller");
  const out = (): boolean => {
    const box = scroller.getBoundingClientRect(), at = row.getBoundingClientRect();
    return at.bottom <= box.top || at.top >= box.bottom;
  };
  scroller.scrollTop = 0;
  if (!out()) scroller.scrollTop = scroller.scrollHeight;
  if (!out()) throw new Error("the list does not scroll far enough to take the row out of its box");
}

// Every read of one session's detail that `page` makes from now on (GET /v1/sessions/{id}), in order: the session, and when it was begun, by the test's clock.
function detailReads(page: Page): { id: string; at: number }[] {
  const reads: { id: string; at: number }[] = [];
  page.on("request", (request) => {
    const id = request.method() !== "GET" || !URL.canParse(request.url()) ? null : DETAIL_PATH.exec(new URL(request.url()).pathname)?.[1] ?? null;
    if (id !== null) reads.push({ id, at: Date.now() });
  });
  return reads;
}

// In the page: from now on, the session the inspector says it shows
// (`data-session`), null for none and while no inspector is drawn, noted with
// the page's own time wherever it changed. The selection moves at a key, and
// a poll of the test's would miss a session it only passed.
function noteInspected(name: string): void {
  const steps: [string | null, number][] = [];
  Reflect.set(window, name, steps);
  const note = (): void => {
    const now = document.querySelector('[data-testid="inspector"]')?.getAttribute("data-session") ?? null;
    const last = steps[steps.length - 1];
    if (last === undefined || last[0] !== now) steps.push([now, Date.now()]);
  };
  new MutationObserver(note).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-session"] });
  note();
}

// In the page: the session the inspector says it shows in the drawing that
// brings the page to an item's route, noted once, in the turn the root says
// that route (`data-route`), which is before the item's screen has told the
// page anything: that screen says what it shows in an effect, after the
// drawing is painted. A read of the test's own comes later than both.
function noteTheOpen(name: string): void {
  const app = document.querySelector('[data-testid="app"]');
  const noted: (string | null)[] = [];
  Reflect.set(window, name, noted);
  if (app === null) return;
  new MutationObserver(() => {
    if (noted.length === 0 && app.getAttribute("data-route") === "item") noted.push(document.querySelector('[data-testid="inspector"]')?.getAttribute("data-session") ?? null);
  }).observe(app, { attributes: true, attributeFilter: ["data-route"] });
}

// What the recorder of the inspected session has noted so far.
async function inspectedSteps(page: Page): Promise<{ session: string | null; at: number }[]> {
  const kept: unknown = await page.evaluate((name): unknown => Reflect.get(window, name), INSPECTED);
  return (Array.isArray(kept) ? kept : []).map((step: unknown) => {
    const session: unknown = member(step, "0");
    return { session: typeof session === "string" ? session : null, at: Number(member(step, "1")) };
  });
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("row16TheWideFleetWithAKeyboard", async ({ page, profile }, info) => {
  test.skip(isPhone(info), DESKTOP_ONLY);
  test.setTimeout(ROW16_MS);
  const seen = watch(profile.context), panes = paneRequests(page);
  // Every snapshot of this test is hera's own with times of last activity that the test sets apart (activityApart).
  const activity = await activityApart(page);
  await openFleet(page);
  const list = page.getByTestId("fleet");
  await expect(page.getByTestId("app")).toHaveAttribute("data-layout", "three");
  // The sessions' rows under their hosts, as the list first draws them: by host.
  const byHost = await page.locator('[data-testid="fleet-section"][data-section^="host:"] [data-testid="session-row"]')
    .evaluateAll((all) => all.map((row) => row.getAttribute("data-session") ?? ""));

  // The sidebar's four entries under Fleet, and each brings its section's heading into view and gives it the focus.
  const entries = page.getByTestId("sidebar").locator('[data-testid^="fleet-nav-"]');
  expect(await entries.evaluateAll((all) => all.map((one) => [one.getAttribute("data-testid"), one.textContent]))).toEqual(NAV.map((entry) => [...entry]));
  const hosts = section(page, "host:hera").getByTestId("fleet-section-title"), topics = section(page, "topics").getByTestId("fleet-section-title");
  await page.getByTestId("fleet-nav-hosts").click();
  await expect(hosts).toBeInViewport();
  await expect(hosts).toBeFocused();
  await page.getByTestId("fleet-nav-topics").click();
  await expect(topics).toHaveText("Topics");
  await expect(topics).toBeInViewport();
  await expect(topics).toBeFocused();

  // J, J, K: the first row, the second, and the first again; and a key held down moves one row.
  const rows = await keyRows(page);
  expect(rows.length, "the rows the keys move over").toBeGreaterThanOrEqual(3);
  const first = rows[0] ?? "", second = rows[1] ?? "";
  await page.keyboard.press("j");
  await selected(page, first);
  await page.keyboard.press("j");
  await selected(page, second);
  await page.keyboard.press("k");
  await selected(page, first);
  await page.keyboard.down("j");
  for (let repeat = 0; repeat < HELD_REPEATS; repeat += 1) await page.keyboard.down("j");
  await page.keyboard.up("j");
  await selected(page, second);
  await page.keyboard.press("k");
  await selected(page, first);

  // Return opens the selected row's screen beside the list, and the selection is kept; O does the same.
  await page.keyboard.press("Enter");
  await expect(detailOf(page, first)).toBeVisible();
  await selected(page, first);
  await expect(list).toBeVisible();
  await page.keyboard.press("j");
  await selected(page, second);
  await page.keyboard.press("o");
  await expect(detailOf(page, second)).toBeVisible();
  await expect(detailOf(page, first)).toHaveCount(0);
  await selected(page, second);
  // Each row opened is an entry of its own: one Back for each returns to the bare Fleet.
  await page.goBack();
  await expect(detailOf(page, first)).toBeVisible();
  await page.goBack();
  await expect(anyDetail(page)).toHaveCount(0);
  await expect(list).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/fleet");
  expect(await state(page), "the entry of the bare Fleet names no screen").not.toEqual(expect.objectContaining({ session_id: expect.anything() }));

  // By status: the sessions under the hosts as one run, in C3.8's precedence.
  const run = section(page, "run").getByTestId("session-row"), statusHead = page.getByTestId("sort-status");
  await statusHead.click();
  await expect(page.locator("th", { has: statusHead })).toHaveAttribute("aria-sort", "ascending");
  await expect(list).toHaveAttribute("data-sort", "status");
  const statuses = await run.evaluateAll((all) => all.map((row) => row.getAttribute("data-status") ?? ""));
  expect(statuses.length, "the rows of the run").toBeGreaterThan(1);
  expect(statuses, "the run's rows, by their statuses").toEqual([...statuses].sort((a, b) => rankOf(a) - rankOf(b)));
  expect(new Set(statuses).size, "the run holds more than one status: " + statuses.join(", ")).toBeGreaterThan(1);
  const byStatus = await run.evaluateAll((all) => all.map((row) => row.getAttribute("data-session") ?? ""));

  // By last activity: exactly the order of the times the page was served, the newest first and the session with
  // none last. That order is first held to be neither the one by status, read just now, nor the one by host, so
  // that a run left as it was, or one that the head did not sort by activity, cannot pass.
  const served = new Map((await lastFleet(page)).sessions.map((one) => [one.id, one.last_activity_at]));
  expect(byStatus.filter((id) => !served.has(id)), "the rows of sessions that the snapshot does not list").toEqual([]);
  const times = byStatus.map((id) => served.get(id) ?? null), none = activity.none();
  expect(times.filter((time) => time === null).length, "the sessions of the run with no last activity, of " + JSON.stringify(times)).toBe(1);
  expect(served.get(none) ?? null, "the session the test served no last activity for is in the run: " + none).toBeNull();
  expect(byStatus).toContain(none);
  expect(new Set(times).size, "the times of last activity are all apart").toBe(times.length);
  const expected = newestFirst(byStatus, served);
  expect(expected[expected.length - 1], "the session with no last activity is the last by it").toBe(none);
  expect(expected, "the order by last activity is not the order by status").not.toEqual(byStatus);
  const hosted = expected.filter((id) => byHost.includes(id));
  expect(hosted.length, "the sessions of the run that the list first drew under their hosts").toBeGreaterThan(1);
  expect(hosted, "the order by last activity is not the order by host").not.toEqual(byHost.filter((id) => expected.includes(id)));
  await page.getByTestId("sort-activity").click();
  await expect(list).toHaveAttribute("data-sort", "lastActivity");
  await expect.poll(() => run.evaluateAll((all) => all.map((row) => row.getAttribute("data-session") ?? "")), {
    message: "the run's rows, by the last activity the page was served, the newest first and none last", timeout: ACT_WAIT_MS,
  }).toEqual(expected);

  // By host: the hosts' sections are back. Nothing after this reads an age: the snapshots are hera's own again.
  await page.getByTestId("sort-host").click();
  await expect(list).toHaveAttribute("data-sort", "host");
  await expect(section(page, "host:hera")).toBeVisible();
  await expect(section(page, "run")).toHaveCount(0);
  await activity.end();

  // With a session's detail open: P opens its pane and Escape returns; C asks hera for its chat.
  const id = await openSession(page, PROSE);
  expect(id).toMatch(SESSION_ID);
  const pane = page.getByTestId("pane"), detail = page.getByTestId("session-detail");
  await page.keyboard.press("p");
  await expect(pane).toHaveAttribute("data-session", id);
  await expect(pane).toHaveAttribute("data-turn", "reading");
  await page.keyboard.press("Escape");
  await expect(pane).toHaveCount(0);
  await expect(detail).toHaveAttribute("data-session", id);
  await page.keyboard.press("c");
  await expect(page.getByTestId("chat")).toHaveAttribute("data-item", "chat:" + id, { timeout: WRITE_WAIT_MS });
  // The opening names its own write (C3.1; W7's Task 50), under which hera records it.
  expect(seen.bodies("POST", "/v1/chats")).toEqual([{ session: id, write_id: expect.stringMatching(WRITE_ID) }]);
  await expect(page.getByTestId("freshness")).toHaveText(/^Live/);
  // One opening of a pane, minutes after any other: hera served every read of it.
  expect(panes.statuses.filter((status) => status !== SERVED), "the reads of a pane that hera did not serve").toEqual([]);
});

test("theInspectorFollowsTheSelectedItem", async ({ page }, info) => {
  test.skip(isPhone(info), DESKTOP_ONLY);
  test.setTimeout(INSPECTOR_MS);
  openForm(MENU);
  // The page reads the fleet with no Fleet open: its snapshots are noted from before its load.
  noteFleet(page);
  const details = detailReads(page), panes = paneRequests(page);
  await openStream(page);
  const app = page.getByTestId("app"), inspector = page.getByTestId("inspector"), toggle = page.getByTestId("inspector-toggle");
  await expect(app).toHaveAttribute("data-layout", "three");
  await expect(question(page, MENU)).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect.poll(() => page.getByTestId("row").count(), { message: "the rows of the stream", timeout: ROW_WAIT_MS }).toBeGreaterThanOrEqual(PRESSES);

  // I shows the inspector, and its button says which way the switch stands.
  await expect(inspector).toHaveCount(0);
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("i");
  await expect(inspector).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(app).toHaveAttribute("data-inspector", "true");

  // J pressed three times within 600 ms: of the sessions the selection passed, hera is asked only for the one it
  // rested on.
  const items = await page.getByTestId("row").evaluateAll((rows) => rows.map((row) => row.getAttribute("data-item") ?? ""));
  await page.evaluate(noteInspected, INSPECTED);
  const from = details.length;
  for (let press = 0; press < PRESSES; press += 1) {
    if (press > 0) await page.waitForTimeout(BETWEEN_PRESSES_MS);
    await page.keyboard.press("j");
  }
  // The selection is on the third row, and has rested there for the inspector's second: what it passed is read off the page's own record.
  await expect(rowOf(page, items[PRESSES - 1] ?? "")).toHaveAttribute("data-selected", "true");
  await expect(page.locator('[data-testid="row"][data-selected="true"]')).toHaveCount(1);
  await waitedOut(page, INSPECTOR_REST_MS);
  const steps = await inspectedSteps(page);
  const rested = steps[steps.length - 1]?.session ?? null;
  const passed = steps.slice(0, -1).flatMap((step, at) => (step.session === null || step.session === rested ? [] : [{ session: step.session, for: (steps[at + 1]?.at ?? 0) - step.at }]));
  expect(passed.length, "the sessions the selection passed over, of " + JSON.stringify(steps)).toBeGreaterThanOrEqual(1);
  expect(passed.filter((one) => one.for >= INSPECTOR_REST_MS), "the sessions the selection stayed a second on: the presses were not made within the second").toEqual([]);
  if (rested === null) await page.waitForTimeout(2 * INSPECTOR_REST_MS);
  else await expect.poll(() => details.slice(from).map((read) => read.id), { message: "hera is asked for the session the selection rested on", timeout: ACT_WAIT_MS }).toContain(rested);
  const asked = details.slice(from).map((read) => read.id);
  expect(asked.filter((id) => passed.some((one) => one.session === id)), "the sessions hera was asked for that the selection only passed").toEqual([]);
  expect(new Set(asked), "hera was asked for the session the selection rested on, and for no other").toEqual(new Set(rested === null ? [] : [rested]));

  // dev-menu's item opened: its status line and its session at once; then its session's word and reason as hera served them, its last response, and its pane.
  await page.evaluate(noteTheOpen, OPENED);
  await openItem(page, MENU);
  expect(await inspector.getByTestId("inspector-status").textContent(), "the status line, read at once").toMatch(/\S/);
  // The inspector names the item's session in the drawing that opens the item (inFrontOf of ui/keys.ts: the
  // root knows the item its entry names, and waits for no effect of the item's screen), and no longer the session
  // of the stream's selected row for a drawing: so the session is read off the inspector at once, and not awaited
  // there, and what the page itself noted in the drawing that opened the item is that session too. It is
  // dev-menu's own, by its title in the snapshot hera served, which is hera's to list and is awaited.
  const shown = await inspector.getAttribute("data-session");
  const atTheOpen: unknown = await page.evaluate((name): unknown => Reflect.get(window, name), OPENED);
  let session = "";
  await expect(async () => {
    session = (await lastFleet(page)).sessions.find((one) => one.title === MENU)?.id ?? "";
    expect(session, "the snapshot lists dev-menu").toMatch(SESSION_ID);
  }, "the snapshot hera served lists dev-menu").toPass({ timeout: INSPECTED_WITHIN_MS });
  expect(shown, "the session the inspector shows, read at once").toBe(session);
  expect(atTheOpen, "the session the inspector showed in the drawing that opened the item").toEqual([session]);
  await expect(async () => {
    const served = (await lastFleet(page)).sessions.find((one) => one.id === session);
    expect(served, "the snapshot lists the session").toBeDefined();
    expect(await inspector.getByTestId("inspector-word").allTextContents()).toEqual([WORDS[served?.status ?? ""]]);
    expect(await inspector.getByTestId("inspector-reason").textContent()).toBe(served?.reason.text);
  }, "the inspector reads what hera served for the item's session").toPass({ timeout: INSPECTED_WITHIN_MS });
  await expect(inspector.getByTestId("inspector-last")).not.toBeEmpty({ timeout: INSPECTED_WITHIN_MS });
  const inspectorsPane = inspector.getByTestId("inspector-pane");
  await expect(inspectorsPane.getByTestId("pane-text")).toContainText(MENU_OPEN, { timeout: INSPECTED_WITHIN_MS });

  // P: the detail shows the pane, the inspector draws none, and the page reads the pane as one view does, never as two.
  const pane = page.getByTestId("pane");
  await page.keyboard.press("p");
  await expect(pane).toHaveAttribute("data-session", session);
  await expect(pane).toHaveAttribute("data-turn", "reading");
  await expect(inspectorsPane).toHaveCount(0);
  await expect(inspector).toBeVisible();
  const before = panes.times.length;
  await page.waitForTimeout(PANE_WATCH_MS);
  const made = panes.times.length - before;
  expect(made, "the reads of the pane while the detail shows it").toBeGreaterThanOrEqual(PANE_READS_LEAST);
  expect(made).toBeLessThanOrEqual(PANE_READS_MOST);
  // Escape returns to the item, and the inspector draws the pane again.
  await page.keyboard.press("Escape");
  await expect(pane).toHaveCount(0);
  await expect(inspectorsPane.getByTestId("pane-text")).toContainText(MENU_OPEN);

  // The inspector is not offered beside the Fleet, whose detail shows the session already; beside a chat its button
  // stands in the chat's bar, pressed, and the inspector is drawn.
  await page.getByTestId("nav-fleet").click();
  await expect(page.getByTestId("fleet-header")).toContainText("hera ", { timeout: LIVE_WAIT_MS });
  await expect(toggle).toHaveCount(0);
  await expect(inspector).toHaveCount(0);
  const prose = await openSession(page, PROSE);
  await page.getByTestId("detail-chat").click();
  await expect(page.getByTestId("chat")).toHaveAttribute("data-item", "chat:" + prose, { timeout: WRITE_WAIT_MS });
  await expect(page.getByTestId("chat-bar").getByTestId("inspector-toggle")).toHaveAttribute("aria-pressed", "true");
  await expect(inspector).toBeVisible();

  // I again, on the stream: the inspector is gone.
  await page.getByTestId("nav-stream").click();
  await expect(page.getByTestId("stream")).toBeVisible();
  await expect(inspector).toBeVisible();
  await page.keyboard.press("i");
  await expect(inspector).toHaveCount(0);
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(app).not.toHaveAttribute("data-inspector", "true");

  // In a window of two panes, and in one of three a pixel too narrow for the detail's floor beside the inspector,
  // there is no button, and I does nothing: wide again, at the project's own 1,440, the switch is as it was left.
  const size = page.viewportSize();
  if (size === null) throw new Error("the project gives its pages no window");
  for (const narrower of NOT_OFFERED) {
    await page.setViewportSize({ width: narrower.width, height: narrower.height });
    try {
      await expect(app, "the layout at " + String(narrower.width)).toHaveAttribute("data-layout", narrower.layout);
      await expect(toggle, "the inspector's button at " + String(narrower.width)).toHaveCount(0);
      await page.keyboard.press("i");
      await expect(inspector, "the inspector at " + String(narrower.width)).toHaveCount(0);
    } finally {
      await page.setViewportSize(size);
    }
    await expect(app).toHaveAttribute("data-layout", "three");
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(inspector).toHaveCount(0);
  }
  // A pane began to be read afresh five times: the inspector's, of the session the keys rested on, of dev-menu's
  // and of the chat's, each once the selection had rested a second and what was left of hera's gap since the tab
  // last let a pane go had passed; and dev-menu's as the detail took it from the inspector, and as the inspector
  // took it back, each the hand-over's wait after the tab let the pane go (PANE_HANDOVER_MS of
  // src/core/side/paneLease.ts). hera served every read: none met its second for a device's captures.
  expect(panes.statuses.filter((status) => status !== SERVED), "the reads of a pane that hera did not serve").toEqual([]);
});

// W7's Task 25: beside a chat the inspector is offered as beside an item,
// with its button in the chat's bar, and its key, I, turns the same switch
// while no field has the focus. In the composer the letter is text. The
// chat is dev-prose's, which the Fleet's Chat opens or opens again; nothing
// is sent, and what was typed into the composer is taken out again.
test("iOpensTheInspectorBesideAChat", async ({ page }, info) => {
  test.skip(isPhone(info), DESKTOP_ONLY);
  test.setTimeout(ROW16_MS);
  await openFleet(page);
  const app = page.getByTestId("app"), inspector = page.getByTestId("inspector"), toggle = page.getByTestId("chat-bar").getByTestId("inspector-toggle");
  await expect(app).toHaveAttribute("data-layout", "three");
  const prose = await openSession(page, PROSE);
  await page.getByTestId("detail-chat").click();
  const chat = page.getByTestId("chat"), composer = page.getByTestId("composer");
  await expect(chat).toHaveAttribute("data-item", "chat:" + prose, { timeout: WRITE_WAIT_MS });
  // The switch is off at first, and no field has the focus.
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(inspector).toHaveCount(0);
  await expect(composer).toBeVisible();
  await expect(composer).not.toBeFocused();

  // I: the inspector, beside the chat, and the bar's button says so.
  await page.keyboard.press("i");
  await expect(inspector).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(app).toHaveAttribute("data-inspector", "true");

  // In the composer the letter is typed, and the switch stands as it was. What was typed is taken out again: no draft is left.
  await composer.click();
  await expect(composer).toBeFocused();
  await page.keyboard.press("i");
  await expect(composer).toHaveValue("i");
  await expect(inspector).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await composer.fill("");
  await expect(composer).toHaveValue("");

  // Escape leaves the composer, and I, with no field focused, hides the inspector again; the chat stands.
  await page.keyboard.press("Escape");
  await expect(composer).not.toBeFocused();
  await page.keyboard.press("i");
  await expect(inspector).toHaveCount(0);
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(app).not.toHaveAttribute("data-inspector", "true");
  await expect(chat).toHaveAttribute("data-item", "chat:" + prose);
});

test("theArrowsStayInTheInspectorsPaneWhileItsBoxHasTheFocus", async ({ page, browserName }, info) => {
  test.skip(isPhone(info), DESKTOP_ONLY);
  test.setTimeout(INSPECTOR_MS);
  openForm(MENU);
  const panes = paneRequests(page);
  await openStream(page);
  const inspector = page.getByTestId("inspector"), item = page.getByTestId("item"), box = inspector.getByTestId("pane-scroll");
  const asked = question(page, MENU);
  await expect(asked).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await asked.getAttribute("data-item")) ?? "";
  await page.keyboard.press("i");
  await expect(inspector).toBeVisible();

  // On the stream: J brings the selection to dev-menu's question, and the inspector, once it has rested, draws that session's pane.
  const rows = await page.getByTestId("row").count();
  for (let press = 0; press < rows; press += 1) {
    await page.keyboard.press("j");
    if ((await page.locator('[data-testid="row"][data-selected="true"]').getAttribute("data-item")) === id) break;
  }
  await expect(rowOf(page, id)).toHaveAttribute("data-selected", "true");
  await expect(item).toHaveCount(0);
  await expect(box.getByTestId("pane-text")).toContainText(MENU_OPEN, { timeout: ACT_WAIT_MS });
  const session = (await inspector.getAttribute("data-session")) ?? "";
  expect(session).toMatch(SESSION_ID);

  // With the pane's box focused, Down and Up are the box's: the stream's selection stays where it was, and so does what the inspector shows.
  await box.focus();
  await expect(box).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowDown");
  await waitedOut(page, INSPECTOR_REST_MS);
  await expect(page.locator('[data-testid="row"][data-selected="true"]')).toHaveCount(1);
  await expect(rowOf(page, id)).toHaveAttribute("data-selected", "true");
  await expect(inspector).toHaveAttribute("data-session", session);
  await expect(item).toHaveCount(0);
  await expect(box).toBeFocused();

  // On the item, in a window short enough that the pane's text is taller than the inspector's box: its keys take a
  // press once its wait is over, and Up and then Down in the focused box are the box's, each leaving that item in
  // front. The item may be the stream's last, from which Down has no item to go to, or its first, from which Up has
  // none: the stream holds more rows than one, so one of the two presses would have left the item.
  expect(rows, "the stream's rows: an arrow has another item to go to").toBeGreaterThan(1);
  await openItem(page, MENU);
  await expect(box.getByTestId("pane-text")).toContainText(MENU_OPEN, { timeout: ACT_WAIT_MS });
  const size = page.viewportSize();
  if (size === null) throw new Error("the project gives its pages no window");
  await page.setViewportSize({ width: size.width, height: SHORT_WINDOW_PX });
  try {
    await waitedOut(page, SETTLE_MS);
    await expect(item).toHaveAttribute("data-item", id);
    // Where the box stands, in CSS pixels from its top. It may stand at its top or at its foot, from which one of
    // the two arrows has nowhere to scroll it: the other then does.
    const place = (): Promise<number> => box.evaluate((drawn) => drawn.scrollTop);
    const stands = await box.evaluate((drawn) => ({ scrollHeight: drawn.scrollHeight, clientHeight: drawn.clientHeight }));
    expect(stands.scrollHeight, "the pane's text is taller than the inspector's box").toBeGreaterThan(stands.clientHeight + TALLER_BY_PX);
    await box.focus();
    await expect(box).toBeFocused();
    const before = await place();
    await page.keyboard.press("ArrowUp");
    await waitedOut(page, INSPECTOR_REST_MS);
    await expect(item, "the item in front after Up").toHaveAttribute("data-item", id);
    const afterUp = await place();
    await page.keyboard.press("ArrowDown");
    await waitedOut(page, INSPECTOR_REST_MS);
    await expect(item, "the item in front after Down").toHaveAttribute("data-item", id);
    const afterDown = await place();
    // What the browser does with a key the page left it is the engine's: Chromium scrolls the focused box by a line, and
    // Playwright's WebKit does not scroll it by an arrow (e2e/pane.spec.ts says what was seen), so that the box's scroll
    // by one of the two presses is held in Chromium.
    if (browserName !== "webkit") expect([afterUp !== before, afterDown !== afterUp], "whether Up scrolled the inspector's box, and whether Down did").toContain(true);
    await expect(inspector).toHaveAttribute("data-session", session);
    await expect(box).toBeFocused();
  } finally {
    await page.setViewportSize(size);
  }
  // The inspector's switch is the page's own, and goes with the test's page; hera served every read of the pane.
  expect(panes.statuses.filter((status) => status !== SERVED), "the reads of a pane that hera did not serve").toEqual([]);
});

test("cActsOnlyOnASelectedRowJohnSeesAndFromTheRowThatHasTheFocus", async ({ page, profile }, info) => {
  test.skip(isPhone(info), DESKTOP_ONLY);
  test.setTimeout(ROW16_MS);
  const seen = watch(profile.context);
  const size = page.viewportSize();
  if (size === null) throw new Error("the project gives its pages no window");
  // A window short enough that the list is taller than its box.
  await page.setViewportSize({ width: size.width, height: SHORT_WINDOW_PX });
  try {
    await openFleet(page);
    const chat = page.getByTestId("chat"), prose = sessionRow(page, PROSE);
    await expect(prose).toBeVisible();
    const id = (await prose.getAttribute("data-session")) ?? "", row = "session:" + id;
    expect(id).toMatch(SESSION_ID);
    const chats = (): unknown[] => seen.bodies("POST", "/v1/chats");
    const before = chats().length;

    // J brings the selection to dev-prose's row, with no detail open; then the list is scrolled until that row is out of its box.
    const count = (await keyRows(page)).length;
    for (let press = 0; press < count; press += 1) {
      await page.keyboard.press("j");
      if ((await page.locator('[data-testid="fleet"] tr[data-row][data-selected="true"]').evaluateAll(namedOnce))[0] === row) break;
    }
    await selected(page, row);
    await expect(anyDetail(page)).toHaveCount(0);
    expect(await prose.evaluate((drawn) => {
      const scroller = drawn.closest(".scroll");
      return scroller !== null && scroller.scrollHeight > scroller.clientHeight;
    }), "the list is taller than its box").toBe(true);
    await prose.evaluate(scrolledAwayFrom);
    await expect(prose).not.toBeInViewport();

    // C asks hera for nothing: it brings the row back, selected, its control focused.
    await page.keyboard.press("c");
    await expect(prose).toBeInViewport();
    await expect(prose.getByTestId("row-open")).toBeFocused();
    await selected(page, row);
    await page.waitForTimeout(SETTLE_MS);
    expect(chats().slice(before), "the chats hera was asked for by C on a row out of sight").toEqual([]);
    await expect(chat).toHaveCount(0);
    expect(new URL(page.url()).pathname).toBe("/fleet");

    // C again, on the row John now sees: hera is asked once for that session's chat.
    await page.keyboard.press("c");
    await expect(chat).toHaveAttribute("data-item", "chat:" + id, { timeout: WRITE_WAIT_MS });
    expect(chats().slice(before)).toEqual([{ session: id, write_id: expect.stringMatching(WRITE_ID) }]);

    // Back on the Fleet, the focus put on another session's row: that row is the selected one, and C asks for its session's chat.
    await page.goBack();
    await expect(chat).toHaveCount(0);
    const ops = sessionRow(page, OPS);
    await expect(ops).toBeVisible();
    const other = (await ops.getAttribute("data-session")) ?? "";
    expect(other).toMatch(SESSION_ID);
    expect(other).not.toBe(id);
    await ops.scrollIntoViewIfNeeded();
    await ops.getByTestId("row-open").focus();
    await selected(page, "session:" + other);
    await expect(ops).toHaveAttribute("data-selected", "true");
    await page.keyboard.press("c");
    await expect(chat).toHaveAttribute("data-item", "chat:" + other, { timeout: WRITE_WAIT_MS });
    expect(chats().slice(before)).toEqual([{ session: id, write_id: expect.stringMatching(WRITE_ID) }, { session: other, write_id: expect.stringMatching(WRITE_ID) }]);
  } finally {
    await page.setViewportSize(size);
  }
});

test("escapeInTheSearchClearsItThenLeavesItAndOnlyThenGoesBack", async ({ page }, info) => {
  test.skip(isPhone(info), DESKTOP_ONLY);
  await openFleet(page);
  const search = page.getByTestId("fleet-search"), detail = page.getByTestId("session-detail");
  // A session's detail beside the list, and words typed in the search.
  const id = await openSession(page, PROSE);
  await search.click();
  await page.keyboard.type("dev");
  await expect(search).toHaveValue("dev");
  await expect(search).toBeFocused();

  // Escape empties the field, which keeps the focus, and the detail stands.
  await page.keyboard.press("Escape");
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
  await expect(detail).toHaveAttribute("data-session", id);
  // Escape again leaves the field, and the detail stands.
  await page.keyboard.press("Escape");
  await expect(search).not.toBeFocused();
  await expect(detail).toHaveAttribute("data-session", id);
  expect(await state(page)).toEqual({ v: 1, session_id: id, view: "session" });
  // A third, outside the field, goes back from the detail.
  await page.keyboard.press("Escape");
  await expect(detail).toHaveCount(0);
  await expect(page.getByTestId("fleet")).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/fleet");
});

test("aPhoneHasNoInspectorAndNoSort", async ({ page }, info) => {
  test.skip(!isPhone(info), PHONE_ONLY);
  openForm(MENU);
  await openStream(page);
  const app = page.getByTestId("app");
  await expect(app).toHaveAttribute("data-layout", "one");
  const absent = async (where: string): Promise<void> => {
    for (const testid of ["inspector-toggle", "inspector", "sort-status"]) await expect(page.getByTestId(testid), testid + " " + where).toHaveCount(0);
  };

  // On the stream, where I does nothing; on an item; and on the Fleet.
  await absent("on the stream");
  await page.keyboard.press("i");
  await expect(app).not.toHaveAttribute("data-inspector", "true");
  await absent("on the stream, after I");
  await openItem(page, MENU);
  await absent("on an item");
  await backToTheStream(page);
  await page.getByTestId("nav-fleet").click();
  await expect(page.getByTestId("fleet-header")).toContainText("hera ", { timeout: LIVE_WAIT_MS });
  await expect(page.getByTestId("session-row").first()).toBeVisible();
  await absent("on the Fleet");
});
