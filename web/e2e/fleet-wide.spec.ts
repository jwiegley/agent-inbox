// The dashboard on a wide window (S11; the design's section 8; row 16 of
// app/README.md's "Phase 2B's dashboard run"), against the fixture fleet, in
// both engines: the Fleet beside its detail with a keyboard, and the
// inspector, the fourth pane of a wide window. The sidebar's four entries
// under Fleet; J, K, Return and O over the list's rows, a held key moving one
// row; the table's three sorts; P, Escape and C on the session John reads.
// And the inspector, which I shows and hides: it follows the selected item,
// asks hera only for the session its selection rested on, and draws no pane
// that the detail already shows. A phone has neither the inspector nor a
// sort, which this file's last test holds in the phone projects, where it is
// the only one that runs.
//
// The native row's Cmd-3 is G then F, a later plan's: `nav-fleet` stands for
// it here. Its "Fleet in a window of its own" is a second tab, which
// pane.spec.ts opens.
//
// The run has one fleet, which the four projects use one after another.
// Nothing here types into a pane or sets the fleet. What stays standing is
// the chat of dev-prose, which row 16 and the inspector's test open, or open
// again, and write nothing into, and dev-menu's open menu.
import type { Locator, Page, TestInfo } from "@playwright/test";
import { INSPECTOR_REST_MS } from "../src/core/side/inspector";
import { PANE_EVERY_MS } from "../src/core/side/pane";
import { expect, LIVE_WAIT_MS, test } from "./fixtures";
import { readEnv } from "./support/env";
import { MENU_OPEN, openForm } from "./support/fleet";
import { lastFleet, noteFleet, openFleet, openSession, paneRequests } from "./support/fleetPage";
import { ACT_WAIT_MS, backToTheStream, member, openItem, openStream, question, ROW_WAIT_MS, rowOf, waitedOut, watch, WRITE_WAIT_MS } from "./support/page";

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
// The fixture sessions these tests read, each by its title: one whose pane and chat row 16 opens, and one that asks a question.
const PROSE = "dev-prose", MENU = "dev-menu";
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
// as many. The detail's view found the lock free a moment after the inspector's let it go, and waits the
// hand-over's second before its first read, which is one of them.
const PANE_WATCH_MS = 4 * PANE_EVERY_MS;
const PANE_READS_LEAST = 3, PANE_READS_MOST = 5;
// A window of the two-pane layout, under the 1,100 CSS pixels from which the inspector is offered.
const NARROWER = { width: 900, height: 900 };
// The name, on a page's `window`, of what the recorder of the inspected session keeps.
const INSPECTED = "e2eInspectedSteps";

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

// Whether a session whose last activity was at `first` may stand before one whose was at `second`, newest first: a
// session with none stands after every one that has it.
function mayStandBefore(first: string | null, second: string | null): boolean {
  if (second === null) return true;
  return first !== null && Date.parse(first) >= Date.parse(second);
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
  await openFleet(page);
  const list = page.getByTestId("fleet");
  await expect(page.getByTestId("app")).toHaveAttribute("data-layout", "three");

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
  const run = section(page, "run").getByTestId("session-row"), byStatus = page.getByTestId("sort-status");
  await byStatus.click();
  await expect(page.locator("th", { has: byStatus })).toHaveAttribute("aria-sort", "ascending");
  await expect(list).toHaveAttribute("data-sort", "status");
  const statuses = await run.evaluateAll((all) => all.map((row) => row.getAttribute("data-status") ?? ""));
  expect(statuses.length, "the rows of the run").toBeGreaterThan(1);
  expect(statuses, "the run's rows, by their statuses").toEqual([...statuses].sort((a, b) => rankOf(a) - rankOf(b)));
  expect(new Set(statuses).size, "the run holds more than one status: " + statuses.join(", ")).toBeGreaterThan(1);

  // By last activity: the newest first, and a session with none last, by what hera served.
  await page.getByTestId("sort-activity").click();
  await expect(list).toHaveAttribute("data-sort", "lastActivity");
  await expect(async () => {
    const served = new Map((await lastFleet(page)).sessions.map((one) => [one.id, one.last_activity_at]));
    const ids = await run.evaluateAll((all) => all.map((row) => row.getAttribute("data-session") ?? ""));
    expect(ids.length, "the rows of the run").toBeGreaterThan(1);
    expect(ids.filter((id) => !served.has(id)), "the rows of sessions that the snapshot does not list").toEqual([]);
    const activity = ids.map((id) => served.get(id) ?? null);
    const outOfOrder = ids.filter((_, at) => at > 0 && !mayStandBefore(activity[at - 1] ?? null, activity[at] ?? null));
    expect(outOfOrder, "the rows that stand after a session whose last activity is older, of " + JSON.stringify(activity)).toEqual([]);
  }, "the run follows the last activity that hera served").toPass({ timeout: ACT_WAIT_MS });

  // By host: the hosts' sections are back.
  await page.getByTestId("sort-host").click();
  await expect(list).toHaveAttribute("data-sort", "host");
  await expect(section(page, "host:hera")).toBeVisible();
  await expect(section(page, "run")).toHaveCount(0);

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
  expect(seen.bodies("POST", "/v1/chats")).toEqual([{ session: id }]);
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

  // dev-menu's item opened: its status line at once; then its session's word and reason as hera served them, its last response, and its pane.
  await openItem(page, MENU);
  expect(await inspector.getByTestId("inspector-status").textContent(), "the status line, read at once").toMatch(/\S/);
  const session = (await inspector.getAttribute("data-session")) ?? "";
  expect(session).toMatch(SESSION_ID);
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

  // In a window of two panes there is no button, and I does nothing: wide again, the switch is as it was left.
  const size = page.viewportSize();
  if (size === null) throw new Error("the project gives its pages no window");
  await page.setViewportSize(NARROWER);
  try {
    await expect(app).toHaveAttribute("data-layout", "two");
    await expect(toggle).toHaveCount(0);
    await page.keyboard.press("i");
    await expect(inspector).toHaveCount(0);
  } finally {
    await page.setViewportSize(size);
  }
  await expect(app).toHaveAttribute("data-layout", "three");
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(inspector).toHaveCount(0);
  // A pane began to be read afresh five times: the inspector's, of the session the keys rested on, of dev-menu's
  // and of the chat's, each a second after the selection came to rest; and dev-menu's as the detail took it from
  // the inspector, and as the inspector took it back, each the hand-over's second after the tab let the pane go
  // (src/core/side/paneLease.ts). hera served every read: none met its second for a device's captures.
  expect(panes.statuses.filter((status) => status !== SERVED), "the reads of a pane that hera did not serve").toEqual([]);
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
