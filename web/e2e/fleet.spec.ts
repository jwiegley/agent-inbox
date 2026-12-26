// The dashboard's run (the native app's runbook (tag native-final), "Phase
// 2B's dashboard run"), its rows
// 1 to 4, 9, 13, 14 and 17, against the fixture fleet, in both engines: the
// Fleet with its own line and its sections; each session's word and reason as
// hera served them; the rows on screen asked for alone, at the model's pace;
// a set of the fleet seen with no reload; a Positron session's row, detail
// and title; a conductor's session that is neither the director's nor a
// steward's; a topic; what section 8 asks of the dashboard's controls and of
// what is grey; the Fleet left alone, which asks only for its snapshot and
// its rows on screen; in one column, the way back from a detail and from a
// pane, which returns to the row John opened and not to the list's top; a
// row that K brings into view from above, which stands clear of its
// section's heading (the parity pass, Task 18); and,
// last, that nothing of the fleet is in any store. Each test is named for
// its row. Rows 8, 10 to 12 and 15 are fleet-detail.spec.ts's. And two
// clauses of the run that no browser held until the parity pass's Task 39,
// each on a device of the test's own: row 8's, a message sent in the chat
// that the Fleet's three taps reach, and the session's reply; and row 13's,
// a message to the conductor's session that the fleet only lists, which
// hera holds with nothing sent, and says so.
//
// The run has one fleet, which the four projects use one after another, and
// this file runs on the worker's own profile, so that its last test reads
// the stores of the page that every test before it drew the Fleet in. A test
// that sets the fleet puts it back in a `finally` and then waits until the
// page reads it as it began. The rows' own tests type into no pane: the
// chats of dev-positron and conductor-dev-ops that rows 9 and 13 open are
// opened and left, with nothing written into them; conductor-dev-ops has
// none until row 13 makes it, an item of hera's store that outlives a reset
// of the fleet.
//
// What the two cases of Task 39 type and leave, in a project. One typed
// operation: row 8's message, a line in dev-prose's pane, which the session
// replies to; row 13's is held by hera, the session having no pane, and
// types nothing. They leave dev-prose's chat in the stream with the reply
// as its newest message, as the chat's own row 7 leaves it; in
// conductor-dev-ops's chat one more message of John's held under its Send
// again, and that chat out of the stream, by Done for now where the message
// brought it in; and no device of their own active.
import type { Locator, Page, Request } from "@playwright/test";
import { ROWS_AGAIN_MS, ROWS_MOST, ROWS_PACE_MS } from "../src/core/side/visible";
import { expect, LIVE_WAIT_MS, paced, test } from "./fixtures";
import { agentsAfter, answered, message, ON_ITS_WAY, ownDevice, recordLines, REPLY_WAIT_MS, said } from "./support/chat";
import { readEnv } from "./support/env";
import { conductorRow, lastFleet, openFleet, openSession, paneRequests, restoreFleet, section, SESSION_ID, sessionRow, setFleet, state, topicRow } from "./support/fleetPage";
import { coloursOf, idle, leastTarget, ratioOf } from "./support/look";
import { ACT_WAIT_MS, dump, FRAMES_MS, member, RECORDED_WAIT_MS, setVisibility, waitedOut, watch, WRITE_ID, WRITE_WAIT_MS } from "./support/page";
import type { Watched } from "./support/page";
import { placeFrames, watchPlace } from "./support/placed";

// The nine words of C3.8, each by the status hera serves: the test's own table, which no file of the client is read for.
const WORDS: Readonly<Record<string, string>> = {
  unreachable: "Unreachable", needs_you: "Needs you", error: "Error", limited: "Limited", paused: "Paused", stale: "Stale", working: "Working",
  idle: "Idle", stopped: "Stopped",
};
// The fleet's two hosts, its three topics in the order agent-mail lists them, and what the topic dev-fleet is for.
const HERA = "hera", REMOTE = "dev-remote";
const TOPICS: readonly string[] = ["dev-fleet", "dev-quiet", "fleet"];
const PINS = "The fixture fleet's pins";
// The fixture session that `dev-fleet set` is tried on, and a session with a doing line and a last response.
const IDLE = "dev-idle", WORKFLOW = "dev-workflow";
// The page's title while a Positron session's screen is on top.
const POSITRON_ITEM = "Positron item";
// A Positron item's title in the tab: the fixed words, after the count where there is one (J224; no count stood there until then).
const POSITRON_TITLE = /^(?:\(\d+\) )?Positron item$/;
// The item's route, under a tag.
const ITEM_URL = /\/item\/[0-9a-f]{16}$/;
// A row's last line, as C11.10 spells it: what the session said, with its time where the read gave one, or what it does.
const LAST_LINE = /^(said( \d\d:\d\d)? "|doing: )/;
// The path of the read of the rows on screen (C3.7), and the two reads an idle Fleet makes, each by its path alone.
const ROWS_PATH = "/v1/sessions";
const FLEET_READS: RegExp[] = [/^\/v1\/fleet$/, /^\/v1\/sessions$/];

// Row 3 leaves the list untouched for this long: twice the 30 s after which the rows on screen are asked for again, and five seconds.
const UNTOUCHED_MS = 65_000;
// How far from 30 s two of row 3's reads may begin and still count as the read made again.
const AGAIN_ROOM_MS = 5_000;
// How much closer than the model's 2 s two reads may be noted: the page paces them by its own clock, and each is timed as its request began.
const PACE_ROOM_MS = 100;
// Row 3's whole time: the loads, the rows' first lines, and the wait.
const ROW3_MS = UNTOUCHED_MS + 2 * LIVE_WAIT_MS + 60_000;
// How long the Fleet's own idle case leaves the page alone, in seconds: past the 30 s at which it reads its snapshot and its rows again.
const FLEET_IDLE_S = 35;
const IDLE_MS = FLEET_IDLE_S * 1_000 + 2 * LIVE_WAIT_MS + 60_000;
// How long a set of dev-idle has to show: hera's next listing, then its next tick, then the frame and the read (some 15 s; the row allows 20).
const SET_WAIT_MS = 20_000;
// How long a remote has to read unreachable after its set, and to come back: hera lists a remote once a minute.
const REMOTE_WAIT_MS = 90_000;
// The section-eight test's whole time: the remote made unreachable and brought back, each within REMOTE_WAIT_MS.
const SECTION8_MS = 2 * REMOTE_WAIT_MS + 2 * LIVE_WAIT_MS + 60_000;
// The floor of a text's contrast with what it is drawn on (section 8). The least height of a control follows the pointer (support/look.ts).
const TEXT_FLOOR = 4.5;
// The longest transition that runs for a reader who asked for less motion, in milliseconds: the look's --t-1.
const REDUCED_MOST_MS = 100;
// A window short enough that the Fleet's list is taller than its scroller, in CSS pixels; and how many rows, at
// the least, K must have brought into view from above under a heading that stays.
const SHORT_WINDOW_PX = 480;
const BROUGHT_LEAST = 2;

// What only the fleet's reads can bring a page: the titles of sessions that
// ask nothing and have no chat, so that the stream never carries them, three
// of hera's reasons, the name of dev-workflow's task, and a topic's purpose.
// Not among them, since the stream may carry each: dev-limited, whose notice
// and chat other specs make; dev-worker, who asked the steward's question;
// and conductor-dev-ops, whose chat row 13 opens on this very profile.
const FLEET_ONLY_TITLES: readonly string[] = [
  "dev-running", WORKFLOW, "dev-doorbell", "dev-auth", "dev-exited", "dev-queued", "dev-hooklag", "dev-remote-workflow", "dev-remote-shell",
];
const FLEET_ONLY_TEXTS: readonly string[] = ["turn running", "background workflow running", "at its prompt", "ledger-check", PINS];
// How much of a said line row 17 looks for.
const SAID_HEAD = 40;

// The two sessions that the cases of Task 39 write to: one with a pane, which replies, and the conductor's, which the fleet only lists.
const PROSE = "dev-prose", OPS = "conductor-dev-ops";
// What John writes to each: row 8's message as the native run sent it, and row 13's.
const ROW8_TEXT = "Append speed matters more here.";
const ROW13_TEXT = "Hold the fixture pins as they are.";
// hera's line for a send whose outcome is not known (C11.4; vocab.py's row `held_uncertain`).
const HELD_UNCERTAIN = "Held: input may have landed; check the session";
// A case that pairs a device, opens the Fleet and waits for a reply.
const CHAT_TEST_MS = 240_000;

// Every said line that hera served a page of this file (GET /v1/sessions), by its session's id: row 17 looks for
// those of the sessions that only the fleet's reads bring.
const saidServed = new Map<string, Set<string>>();

function noteSaid(page: Page): void {
  page.on("response", (response) => {
    if (response.request().method() !== "GET" || new URL(response.url()).pathname !== ROWS_PATH || response.status() !== 200) return;
    void response.json().then((body: unknown) => {
      const sessions = member(body, "sessions");
      for (const one of Array.isArray(sessions) ? sessions : []) {
        const id: unknown = member(one, "id"), said: unknown = member(one, "said");
        if (typeof id !== "string" || typeof said !== "string") continue;
        const kept = saidServed.get(id) ?? new Set<string>();
        kept.add(said);
        saidServed.set(id, kept);
      }
    }, () => undefined);
  });
}

// One read of the rows on screen that a page made: the ids it named, in the request's order; when it began, by the
// test's clock at the request's arrival and, once it is answered, by the browser's own; and what it was answered.
interface RowsRead { ids: string[]; request: Request; noted: number; status: number | null }

// Every read of the rows on screen that `page` makes from now on (GET /v1/sessions?ids=), in order. watch() of
// support/page.ts keeps a request's path without its query, so the ids are read here.
function rowsReads(page: Page): RowsRead[] {
  const reads: RowsRead[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (request.method() !== "GET" || url.pathname !== ROWS_PATH) return;
    reads.push({ ids: (url.searchParams.get("ids") ?? "").split(",").filter((id) => id !== ""), request, noted: Date.now(), status: null });
  });
  page.on("response", (response) => {
    const read = reads.find((one) => one.request === response.request());
    if (read !== undefined) read.status = response.status();
  });
  return reads;
}

// When a read began, in milliseconds since 1970: the browser's own time for the request, or the test's where the browser gave none.
function began(read: RowsRead): number {
  const started = read.request.timing().startTime;
  return started > 0 ? started : read.noted;
}

// The name, on a page's `window`, of what the recorder of the rows on screen keeps.
const ROWS_SEEN = "e2eFleetRowsSeen";

// In the page, from its first document on: at each frame and at each change of the document, the session rows of
// the Fleet's list that stand in the box of the list's scroller, which is the box the page itself counts a row on
// screen in. `ever` holds the session of every row that stood there at any reading, and `now` those of the last
// reading, each with its last line, null for a row without one. A row is asked for once it is on screen, and a row
// that grows as its line comes pushes the rows under it out of the box: so what was on screen is read from the
// first drawing on, and not once.
function noteRowsOnScreen(name: string): void {
  const kept: { ever: Record<string, true>; now: Record<string, string | null>; drawn: number } = { ever: {}, now: {}, drawn: 0 };
  Reflect.set(window, name, kept);
  const note = (): void => {
    const list = document.querySelector('[data-testid="fleet"]');
    const scroller = list === null ? null : list.closest(".scroll");
    if (list === null || scroller === null) return;
    const box = scroller.getBoundingClientRect(), rows = list.querySelectorAll('[data-testid="session-row"]'), now: Record<string, string | null> = {};
    for (const row of rows) {
      const at = row.getBoundingClientRect(), id = row.getAttribute("data-session");
      if (id === null || at.height === 0 || at.bottom < box.top || at.top > box.bottom) continue;
      kept.ever[id] = true;
      now[id] = row.querySelector('[data-testid="session-last"]')?.textContent ?? null;
    }
    kept.now = now;
    kept.drawn = rows.length;
  };
  const frame = (): void => {
    note();
    requestAnimationFrame(frame);
  };
  new MutationObserver(note).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
  requestAnimationFrame(frame);
}

// What the recorder of the rows on screen holds now: the sessions ever on screen, those on screen at its last
// reading with their last lines, and how many session rows the list drew then.
async function rowsOnScreen(page: Page): Promise<{ ever: string[]; now: [string, string | null][]; drawn: number }> {
  const kept: unknown = await page.evaluate((name): unknown => Reflect.get(window, name), ROWS_SEEN);
  const ever = member(kept, "ever"), now = member(kept, "now"), drawn = member(kept, "drawn");
  if (typeof ever !== "object" || ever === null || typeof now !== "object" || now === null || typeof drawn !== "number")
    throw new Error("the page records no rows on screen: the recorder is added before the page is loaded");
  return { ever: Object.keys(ever), now: Object.entries(now).map(([id, last]): [string, string | null] => [id, typeof last === "string" ? last : null]), drawn };
}

// The chat's screen once a page of the messages of the chat of the session `session` has come.
function listedChat(page: Page, session: string): Locator {
  return page.locator('[data-testid="chat"][data-listed="true"][data-item="chat:' + session + '"]');
}

// The chat of the session `title`, reached from the Fleet as John reaches it, by three taps: the session's row, and
// Chat at the foot of its detail, which asks hera for that session's chat. The session's id, once the chat is listed.
async function chatFromTheFleet(page: Page, title: string): Promise<string> {
  await openFleet(page);
  const session = await openSession(page, title);
  await page.getByTestId("detail-chat").click();
  await expect(listedChat(page, session), "the chat of " + title + ", listed").toBeVisible({ timeout: WRITE_WAIT_MS });
  return session;
}

// The line that hera served for John's message `id` (`delivery.line`, C2.2), in the newest page of a chat's messages
// that holds the message among those answered after the first `skip` of them; null while none of those holds it.
function servedLine(seen: Watched, id: string, skip: number): unknown {
  for (const page of seen.responses("GET", "/messages").slice(skip).reverse()) {
    const messages = member(page.json, "messages");
    const mine = (Array.isArray(messages) ? messages : []).find((one: unknown) => member(one, "message_id") === id);
    if (mine !== undefined) return member(member(mine, "delivery"), "line") ?? null;
  }
  return null;
}

// The button of the stopped group of the host `host`.
function stoppedGroup(page: Page, host: string): Locator {
  return page.locator('[data-testid="stopped-group"][data-host="' + host + '"]');
}

// Back to the Fleet's list from the detail, the steward or the topic on top, by the screen's own way back.
async function backToTheList(page: Page): Promise<void> {
  await page.getByTestId("detail-back").click();
}

// In the page: every row of the Fleet's list as it is drawn, its session, its status, its word, null for a row with none, and its reason.
function drawnRows(rows: Element[]): { id: string | null; status: string | null; word: string | null; reason: string | null }[] {
  return rows.map((row) => ({
    id: row.getAttribute("data-session"), status: row.getAttribute("data-status"),
    word: row.querySelector('[data-testid="session-word"]')?.textContent ?? null,
    reason: row.querySelector('[data-testid="session-reason"]')?.textContent ?? null,
  }));
}

// In the page: every button of the Fleet's list that is drawn under `least` CSS pixels tall, by its test id and its height.
function shortButtons(least: number): string[] {
  const short: string[] = [];
  for (const button of document.querySelectorAll('[data-testid="fleet"] button')) {
    const height = button.getBoundingClientRect().height;
    if (height > 0 && height < least) short.push((button.getAttribute("data-testid") ?? "button") + " " + String(height));
  }
  return short;
}

// In the page: what has the focus, where it is a row's own control of the Fleet's list: its row's session, null for
// a row that is no session's, the control's accessible name, and the row's own words in the order a reader hears
// them, its word, its title, its host and hera's reason. `inList` says whether the focus is in the list at all.
function focusedRow(): { inList: boolean; session: string | null; name: string | null; words: string | null } {
  const active = document.activeElement;
  const inList = active !== null && active.closest('[data-testid="fleet"]') !== null;
  const row = active === null || active.getAttribute("data-testid") !== "row-open" ? null : active.closest('[data-testid="session-row"]');
  if (active === null || row === null) return { inList, session: null, name: null, words: null };
  const text = (testid: string): string | null => row.querySelector('[data-testid="' + testid + '"]')?.textContent ?? null;
  const host = text("session-host");
  const words = [text("session-word"), text("session-title"), host === null ? null : "on " + host, text("session-reason")].filter((part) => part !== null);
  return { inList, session: row.getAttribute("data-session"), name: active.getAttribute("aria-label"), words: words.join(", ") };
}

// The name, on a page's `window`, of what the recorder of motion keeps.
const MOTION = "e2eFleetMotion";
// A motion that has no end, as the recorder writes it.
const ENDLESS = 1_000_000_000;

// In the page: from now on, how long each transition and each animation that begins anywhere in the document lasts,
// its delay with it, in milliseconds.
function noteMotion(p: { name: string; endless: number }): void {
  const lasted: number[] = [];
  Reflect.set(window, p.name, lasted);
  const note = (event: Event): void => {
    if (!(event.target instanceof Element)) return;
    for (const one of event.target.getAnimations()) {
      const end = one.effect?.getComputedTiming().endTime;
      lasted.push(typeof end === "number" && Number.isFinite(end) ? end : p.endless);
    }
  };
  for (const type of ["transitionrun", "animationstart"]) document.addEventListener(type, note, true);
}

// In the page: how long every motion lasts that the page ran or could run, in milliseconds: what the recorder of
// motion noted; every transition and animation that runs in the document now; and, of every element drawn, the
// longest transition its computed style gives it, its delay with it, where that is above nothing. Nothing moves on
// the dashboard as it is built, so the first two are empty lists there: the third is what a rule of the sheets
// that gave an element a transition would be read from, whether or not the test caught it running.
function motionNoted(p: { name: string; endless: number }): number[] {
  const lasted: unknown = Reflect.get(window, p.name);
  const running = document.getAnimations().map((one) => {
    const end = one.effect?.getComputedTiming().endTime;
    return typeof end === "number" && Number.isFinite(end) ? end : p.endless;
  });
  const ms = (times: string): number => Math.max(0, ...times.split(",").map((time) => parseFloat(time) * (time.trim().endsWith("ms") ? 1 : 1_000)));
  const given: number[] = [];
  for (const element of document.querySelectorAll("*")) {
    const style = getComputedStyle(element), longest = ms(style.transitionDuration);
    if (longest > 0) given.push(longest + ms(style.transitionDelay));
  }
  return [...(Array.isArray(lasted) ? lasted.map(Number) : [p.endless]), ...running, ...given];
}

// The name, on a page's `window`, of what the recorder of the rows' return keeps.
const RETURN = "e2eFleetReturn";

// In the page: from now on, at each change of the document, how many session rows the Fleet's list holds and how
// many of them hold a last line, noted wherever either number changed. The lines come a read after the rows, sooner
// than a poll of the test's would see.
function noteReturn(name: string): void {
  const steps: [number, number][] = [];
  Reflect.set(window, name, steps);
  const note = (): void => {
    const rows = document.querySelectorAll('[data-testid="session-row"]').length, lines = document.querySelectorAll('[data-testid="session-last"]').length;
    const last = steps[steps.length - 1];
    if (last === undefined || last[0] !== rows || last[1] !== lines) steps.push([rows, lines]);
  };
  new MutationObserver(note).observe(document.body, { subtree: true, childList: true });
  note();
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

// Every page of this file has its said lines noted, for the file's last test.
test.beforeEach(({ page }) => {
  noteSaid(page);
});

test("row1TheFleetOpensWithItsHeaderAndSections", async ({ page }, info) => {
  await openFleet(page);
  // The frame's line says that the page is live, and the Fleet's own line under it names hera's sessions and the remotes'.
  await expect(page.getByTestId("freshness")).toHaveText(/^Live \u00B7 synced \d+ s ago/);
  await expect(page.getByTestId("fleet-header")).toHaveText(/^hera \d+ \u00B7 remotes \d+/);

  // Needs you first, then Stewards and conductors, Topics, and the sessions by host, hera's first.
  const keys = await page.getByTestId("fleet-section").evaluateAll((sections) => sections.map((one) => one.getAttribute("data-section")));
  expect(keys.slice(0, 4)).toEqual(["needs", "conductors", "topics", "host:" + HERA]);
  expect(keys).toContain("host:" + REMOTE);
  await expect(section(page, "needs").getByTestId("fleet-section-title")).toHaveText(/^Needs you \d+$/);
  await expect(section(page, "conductors").getByTestId("fleet-section-title")).toHaveText("Stewards and conductors");
  await expect(section(page, "topics").getByTestId("fleet-section-title")).toHaveText("Topics");
  await expect(section(page, "host:" + HERA).getByTestId("fleet-section-title")).toHaveText("Sessions \u00B7 hera");
  await expect(section(page, "host:" + HERA).getByTestId("host-line")).toContainText("1 archived");
  await expect(stoppedGroup(page, HERA)).toHaveText(/^Stopped \d+ \u203A$/);
  await expect(stoppedGroup(page, HERA)).toHaveAttribute("aria-expanded", "false");
  expect(await page.getByTestId("topic-row").evaluateAll((rows) => rows.map((row) => row.getAttribute("data-topic")))).toEqual(TOPICS);

  // A phone's one column holds the list within its width, and offers no sort; beside a detail the table sorts.
  const sort = page.getByTestId("sort-status");
  if (info.project.name.endsWith("-phone")) {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "the page does not scroll sideways").toBe(true);
    await expect(sort).toHaveCount(0);
  } else await expect(sort).toBeVisible();
});

test("row2EveryWordWithItsReasonAsServed", async ({ page }) => {
  await openFleet(page);
  await stoppedGroup(page, HERA).click();
  await expect(stoppedGroup(page, HERA)).toHaveAttribute("aria-expanded", "true");
  const rows = page.getByTestId("session-row");

  // Every session's row against the bytes of the snapshot hera served the page: its status, the word of that status
  // by the test's own table, and hera's reason as it stands. The page draws a snapshot a moment after it came.
  await expect(async () => {
    const served = new Map((await lastFleet(page)).sessions.map((one) => [one.id, one]));
    const drawn = await rows.evaluateAll(drawnRows);
    expect(drawn.length, "the session rows of the list").toBeGreaterThan(0);
    expect(drawn).toEqual(drawn.map((row) => {
      const session = served.get(row.id ?? "");
      return { id: row.id, status: session?.status, word: WORDS[session?.status ?? ""] ?? null, reason: session?.reason.text };
    }));
  }, "each row reads what hera served for its session").toPass({ timeout: ACT_WAIT_MS });

  // The rows that the gateway's README gives a reading (its development section, step 6), each by its title.
  const reads = async (title: string, word: string | null, reason: string): Promise<void> => {
    const row = sessionRow(page, title);
    if (word !== null) await expect(row.getByTestId("session-word"), title).toHaveText(word);
    await expect(row.getByTestId("session-reason"), title).toHaveText(reason);
  };
  await reads("dev-auth", "Error", "authentication failed");
  await reads("dev-exited", null, "process exited with code 137");
  await reads(WORKFLOW, "Working", "background workflow running");
  await reads("dev-doorbell", "Idle", "at its prompt; a background shell runs");
  await reads("dev-queued", "Stopped", "queued; starts when its group has room");
  await expect(sessionRow(page, "dev-archived"), "an archived session has no row").toHaveCount(0);
  const quiet = conductorRow(page, "dev-quiet-steward");
  await expect(quiet.getByTestId("conductor-word")).toHaveText("Paused");
  await expect(quiet.getByTestId("conductor-reason")).toHaveText(/^paused since \d\d:\d\dZ$/);
});

test("row3RowsOnScreenAreAskedForAloneAndKeepTheirLines", async ({ page }) => {
  test.setTimeout(ROW3_MS);
  await page.addInitScript(noteRowsOnScreen, ROWS_SEEN);
  const reads = rowsReads(page);
  await openFleet(page);
  await expect(page.getByTestId("session-last").first(), "a row's last line").toBeVisible({ timeout: LIVE_WAIT_MS });

  // The list is left untouched.
  await page.waitForTimeout(UNTOUCHED_MS);
  const seen = await rowsOnScreen(page), asked = [...reads];
  expect(asked.length, "the reads of the rows on screen").toBeGreaterThanOrEqual(2);

  // Each read names at most fifty sessions, and each of them one whose row stood on screen.
  for (const read of asked) {
    expect(read.ids.length).toBeGreaterThanOrEqual(1);
    expect(read.ids.length).toBeLessThanOrEqual(ROWS_MOST);
    expect(read.ids.filter((id) => !seen.ever.includes(id)), "the sessions asked for whose row was never on screen").toEqual([]);
  }
  // The list is longer than its box, in a phone's window and in a desktop's: a row off screen was there to be asked for, and was not.
  expect(seen.ever.length, "the rows ever on screen, of " + String(seen.drawn)).toBeLessThan(seen.drawn);

  // No two reads began inside the model's 2 s, two of them began the model's 30 s apart, and hera refused none for its pace.
  const times = asked.map(began), gaps = times.slice(1).map((time, at) => time - (times[at] ?? time));
  expect(gaps.filter((gap) => gap < ROWS_PACE_MS - PACE_ROOM_MS), "the reads that began less than 2 s after the one before").toEqual([]);
  expect(gaps.filter((gap) => Math.abs(gap - ROWS_AGAIN_MS) <= AGAIN_ROOM_MS).length, "the reads made again after 30 s, of the gaps " + gaps.join(", "))
    .toBeGreaterThanOrEqual(1);
  expect(asked.map((read) => read.status).filter((status) => status !== null && status !== 200), "the reads hera did not serve").toEqual([]);

  // A row on screen kept its line.
  expect(seen.now.map(([, last]) => last).filter((last) => last !== null && LAST_LINE.test(last)).length, "the rows on screen with a last line").toBeGreaterThanOrEqual(1);
});

test("anIdleFleetAsksOnlyForItsSnapshotAndItsRowsOnScreen", async ({ page }) => {
  test.setTimeout(IDLE_MS);
  const reads = rowsReads(page);
  await openFleet(page);
  await expect(page.getByTestId("session-last").first(), "a row's last line").toBeVisible({ timeout: LIVE_WAIT_MS });
  const before = reads.length;
  // With no input the page begins no request but its two reads, each named by its path.
  await idle(page, FLEET_IDLE_S, FLEET_READS);
  // The read of the rows was made again meanwhile, and every one of them named its sessions.
  expect(reads.length, "the reads of the rows on screen, with those of the idle time").toBeGreaterThan(before);
  expect(reads.filter((read) => read.ids.length === 0), "the reads that carried no ids").toEqual([]);
});

test("row4ASetShowsWithinTwentySecondsWithNoReload", async ({ page }) => {
  const MARK = "e2eFleetNoReload";
  await openFleet(page);
  const row = sessionRow(page, IDLE);
  await expect(row).toBeVisible();
  await page.evaluate((name) => { Reflect.set(window, name, true); }, MARK);
  try {
    setFleet([IDLE, "status=running", "substate=running"]);
    await expect(row.getByTestId("session-word")).toHaveText("Working", { timeout: SET_WAIT_MS });
    await expect(row.getByTestId("session-reason")).toHaveText("turn running");
    expect(await page.evaluate((name): unknown => Reflect.get(window, name), MARK), "the document is the one the mark was set on").toBe(true);
  } finally {
    restoreFleet();
  }
  // The fleet reads as it began again, for the tests after this one.
  await expect(row.getByTestId("session-reason")).toHaveText("at its prompt", { timeout: LIVE_WAIT_MS });
});

test("row9APositronSessionsRowDetailAndTitle", async ({ page }) => {
  await openFleet(page);
  // The row shows its title: a session's title is no Positron text (C1.6).
  const row = sessionRow(page, "dev-positron");
  await expect(row.getByTestId("session-title")).toHaveText("dev-positron");
  await expect(row).toHaveAttribute("data-positron", "true");

  // Its detail's heading is its title, and the page's title names no Positron session.
  const id = await openSession(page, "dev-positron");
  await expect(page.getByTestId("detail-title")).toHaveText("dev-positron");
  await expect(page).toHaveTitle(POSITRON_TITLE);
  expect(await state(page)).toEqual({ v: 1, session_id: id, view: "session" });

  // Its chat, from the detail's foot.
  await page.getByTestId("detail-chat").click();
  await expect(page.getByTestId("chat")).toHaveAttribute("data-item", "chat:" + id, { timeout: WRITE_WAIT_MS });
  await expect(page).toHaveURL(ITEM_URL);
  await expect(page).toHaveTitle(POSITRON_TITLE);

  // Back to the Fleet, and the page hidden: the cover is over it. Shown again, the page is live, and the rows come
  // back, first without their last lines and then with them.
  await page.getByTestId("chat-back").click();
  await backToTheList(page);
  await expect(page.getByTestId("fleet-header")).toHaveText(/^hera \d+ \u00B7 remotes \d+/);
  await setVisibility(page, "hidden");
  await expect(page.getByTestId("cover")).toBeVisible();
  await page.evaluate(noteReturn, RETURN);
  await setVisibility(page, "visible");
  await expect(page.getByTestId("cover")).toBeHidden();
  await expect(page.getByTestId("freshness")).toHaveText(/^Live/, { timeout: LIVE_WAIT_MS });
  await expect(page.getByTestId("session-last").first()).toBeVisible({ timeout: LIVE_WAIT_MS });
  const steps: unknown = await page.evaluate((name): unknown => Reflect.get(window, name), RETURN);
  const counts = (Array.isArray(steps) ? steps : []).map((step: unknown): [number, number] => [Number(member(step, "0")), Number(member(step, "1"))]);
  const withLines = counts.findIndex(([, lines]) => lines > 0);
  expect(withLines, "a drawing whose rows hold a last line, of " + JSON.stringify(counts)).toBeGreaterThan(0);
  expect(counts.slice(0, withLines).some(([rows]) => rows > 0), "the rows were drawn without their lines first, of " + JSON.stringify(counts)).toBe(true);
});

test("row13AConductorThatIsNeithersIsASessionWithItsMark", async ({ page, profile }) => {
  const seen = watch(profile.context);
  await openFleet(page);
  // A session's row among hera's, with its role's mark.
  const row = section(page, "host:" + HERA).getByTestId("session-row").filter({ has: page.getByTestId("session-title").and(page.getByText("conductor-dev-ops", { exact: true })) });
  await expect(row.getByTestId("session-mark")).toHaveText("conductor");
  const id = await openSession(page, "conductor-dev-ops");

  // Chat, from its detail, asks hera for that session's chat and opens it.
  await page.getByTestId("detail-chat").click();
  await expect(page.getByTestId("chat")).toHaveAttribute("data-item", "chat:" + id, { timeout: WRITE_WAIT_MS });
  await expect(page).toHaveURL(ITEM_URL);
  // The opening names its own write (C3.1; W7's Task 50), under which hera records it.
  expect(seen.bodies("POST", "/v1/chats")).toEqual([{ session: id, write_id: expect.stringMatching(WRITE_ID) }]);
});

// Row 8's clause that the dashboard's specs left to the chat's (the parity pass's Task 39): the message and its
// reply. On a device of the test's own, under no hold: the Fleet, dev-prose's row, its detail and Chat are the three
// taps to the composer; the message is taken, and the strip names the session. Since J210 a chat opened so stands
// in the pass as one opened from its row does (src/core/chat/goOn.ts, `repliesPark`): the message says `park`, and
// the pane goes on from the chat once hera took it. The chat is reached again by the same three taps: it holds the
// message, under which every line read is one of hera's for a message on its way, until the session's reply stands
// after it, as row 7 of the chat's own specs waits for it; a message that has its reply reads no line (C11.4), and
// hera may have the reply before the chat is on screen again.
test("aMessageToASessionAndItsReplyShowInItsChat", async ({ fresh }) => {
  test.setTimeout(CHAT_TEST_MS);
  const { page, seen } = await ownDevice(fresh, 0);
  const session = await chatFromTheFleet(page, PROSE);
  const atTheSend = await recordLines(page);

  const id = await said(page, seen, ROW8_TEXT);
  await expect.poll(() => answered(seen), { message: "hera took the message", timeout: WRITE_WAIT_MS }).toEqual([202]);
  await expect.poll(async () => (await atTheSend.strip()).map(([line]) => line), "the strip's lines").toContain("Message to " + PROSE);
  expect(member(seen.bodies("POST", "/messages")[0], "park"), "the message parks its chat").toBe(true);
  await expect(page.locator('[data-testid="chat"][data-item="chat:' + session + '"]'), "the pane went on from the chat once hera took the message").toHaveCount(0);

  // The chat again, by the Fleet: the page is loaded on the way, so the lines under the message are recorded anew.
  await chatFromTheFleet(page, PROSE);
  const lines = await recordLines(page);
  await expect(message(page, id).getByTestId("message-text"), "the chat holds the message").toHaveText(ROW8_TEXT);
  await expect.poll(async () => {
    const read = await lines.delivery(id);
    if (read.some((line) => ON_ITS_WAY.test(line))) return "on its way";
    return (await message(page, id).getByTestId("delivery-line").count()) === 0 && (await agentsAfter(page, id)) > 0 ? "replied" : "read so far: " + read.join(", ");
  }, { message: "the message reads one of hera's lines for a message on its way, or has its reply", timeout: REPLY_WAIT_MS }).toMatch(/^(?:on its way|replied)$/);
  await expect.poll(() => agentsAfter(page, id), { message: "an agent message joins after John's", timeout: REPLY_WAIT_MS }).toBeGreaterThan(0);
  const read = await lines.delivery(id);
  expect(read, "every line read under the message is hera's for a message on its way").toEqual(read.map(() => expect.stringMatching(ON_ITS_WAY)));
  expect(seen.bodies("POST", "/messages"), "one message was posted").toHaveLength(1);
});

// Row 13's clause, a message to a conductor that the fleet only lists (the parity pass's Task 39). The native run's
// row read a held message: the fleet's stand-in for agent-deck refuses a session with no pane, in words that do
// not say that nothing was typed, and hera holds the message as one that may have landed (C8.6; CC-271). On a device of the test's own, under no hold: conductor-dev-ops's chat, opened as row
// 13 opens it; a message, which hera takes. Since J210 the message says `park` and the pane goes on from the chat
// once hera took it (src/core/chat/goOn.ts, `repliesPark`). The Inbox lists no row of a conductor's chat
// (src/core/stream/model.ts, J131), so the chat is reached again as it was reached, by the Fleet: there the
// message has come to its line. The page is then loaded again, so that it reads the chat's messages from
// hera, and the line that hera served for that message is the one the page draws, letter for letter, which is
// hera's line for such a send. The chat is left out of the stream: the held message
// brought it in, and Done for now takes it out again, so that no later spec finds a row more in its stream.
test("aMessageToAConductorWithNoPaneIsHeldAndSaysSo", async ({ fresh }) => {
  test.setTimeout(CHAT_TEST_MS);
  const { page, seen } = await ownDevice(fresh, 0);
  const session = await chatFromTheFleet(page, OPS);

  const id = await said(page, seen, ROW13_TEXT);
  await expect.poll(() => answered(seen), { message: "hera took the message", timeout: WRITE_WAIT_MS }).toEqual([202]);
  expect(member(seen.bodies("POST", "/messages")[0], "park"), "the message parks its chat").toBe(true);
  await expect(listedChat(page, session), "the pane went on from the chat once hera took the message").toHaveCount(0);
  // The chat again, by the Fleet: the message that hera held.
  await chatFromTheFleet(page, OPS);
  const drawn = message(page, id).getByTestId("delivery-line"), again = message(page, id).getByTestId("send-again");
  await expect(drawn, "hera's line for a send whose outcome is not known").toHaveText(HELD_UNCERTAIN, { timeout: RECORDED_WAIT_MS });

  // Loaded again on the chat, the page reads its messages from hera: what hera served for this one, and what the page draws.
  const before = seen.responses("GET", "/messages").length;
  await paced(page);
  await page.reload();
  await expect(listedChat(page, session), "the chat, listed again after the load").toBeVisible({ timeout: LIVE_WAIT_MS });
  await expect.poll(() => servedLine(seen, id, before), { message: "hera served a line for the message", timeout: WRITE_WAIT_MS }).not.toBeNull();
  const served = servedLine(seen, id, before);
  await expect.poll(() => drawn.textContent(), "the page draws the line that hera served, letter for letter").toBe(served);
  expect(served, "hera's line for a send whose outcome is not known").toBe(HELD_UNCERTAIN);
  await expect(again, "which is never offered again: it may have landed").toHaveCount(0);
  expect([seen.bodies("POST", "/messages").length, seen.bodies("POST", "/resend").length], "one message was posted, and none sent again").toEqual([1, 0]);

  // The chat out of the stream again. The bottom offers Next after a send until the composer changes (S7.2): it is
  // written in and emptied, and the bottom then says whether the chat stands in the stream, where Done for now
  // takes it out, or was left for now by a project before, where John's message does not bring it back (S7.3).
  const chat = page.getByTestId("chat"), composer = page.getByTestId("composer");
  await composer.fill("x");
  await expect(chat).toHaveAttribute("data-bottom", "send");
  await composer.fill("");
  await expect(chat).toHaveAttribute("data-bottom", /^(?:doneForNow|next)$/, { timeout: RECORDED_WAIT_MS });
  if ((await chat.getAttribute("data-bottom")) === "doneForNow") {
    await page.getByTestId("done-for-now").click();
    await expect.poll(() => seen.responses("POST", "/done").map((answer) => answer.status), { message: "hera took Done for now", timeout: WRITE_WAIT_MS }).toEqual([202]);
  }
});

test("row14ATopic", async ({ page }) => {
  await openFleet(page);
  const topic = page.getByTestId("topic-screen"), steward = page.getByTestId("steward-detail");

  // The topic, by its channel: its purpose, its line, and its steward, who opens from it.
  await topicRow(page, "dev-fleet").getByTestId("row-open").click();
  await expect(topic).toHaveAttribute("data-topic", "dev-fleet");
  await expect(page.getByTestId("detail-title")).toHaveText("+dev-fleet");
  await expect(topic.getByTestId("topic-purpose")).toHaveText(PINS);
  await expect(topic.getByTestId("topic-line")).toHaveText(/^\d+ posts? in 7 days \u00B7 last (\d\d:\d\dZ|post none) \u00B7 \d+ members?$/);
  expect(await state(page)).toEqual({ v: 1, topic: "dev-fleet" });
  await expect(topic.getByTestId("topic-steward")).toHaveText("Steward dev-steward");
  await topic.getByTestId("topic-steward").click();
  await expect(steward).toHaveAttribute("data-steward", "dev-steward");
  expect(await state(page)).toEqual({ v: 1, steward: "dev-steward" });

  // Back to the topic, and to the list; a topic that no steward keeps says so.
  await backToTheList(page);
  await expect(topic).toHaveAttribute("data-topic", "dev-fleet");
  await backToTheList(page);
  await expect(topic).toHaveCount(0);
  await topicRow(page, "fleet").getByTestId("row-open").click();
  await expect(topic).toHaveAttribute("data-topic", "fleet");
  await expect(topic.getByTestId("topic-no-steward")).toHaveText("No steward");
  await expect(topic.getByTestId("topic-steward")).toHaveCount(0);
});

test("backInOneColumnReturnsToTheRowJohnOpened", async ({ page }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: one column, where a detail takes the list's place");
  const seen = paneRequests(page);
  await openFleet(page);
  const detail = page.getByTestId("session-detail"), pane = page.getByTestId("pane");
  // The list's scroller, as the page itself finds it; and how far down it stands.
  const scrollTop = (): Promise<number> => page.getByTestId("fleet").evaluate((list) => list.closest(".scroll")?.scrollTop ?? -1);

  // A low row: the last session's row the list draws, brought on screen, which moves the list from its top.
  const rows = page.getByTestId("session-row");
  await expect(rows.first()).toBeVisible();
  const id = (await rows.last().getAttribute("data-session")) ?? "";
  expect(id).toMatch(SESSION_ID);
  const row = page.locator('[data-testid="session-row"][data-session="' + id + '"]').last();
  await row.scrollIntoViewIfNeeded();
  await expect(row).toBeInViewport();
  expect(await scrollTop(), "how far the list stands from its top with its last row on screen").toBeGreaterThan(0);

  // Opened, and left by the detail's own way back: the list is drawn anew, and stands at that row, selected. And
  // in every frame that shows the list anew: none is drawn with the list at its top before it stands at his row
  // (the polish wave's audit 1, row 1; support/placed.ts).
  await row.getByTestId("row-open").click();
  await expect(detail).toHaveAttribute("data-session", id);
  await watchPlace(page, { list: '[data-testid="fleet"]', rows: "tr[data-row]", row: '[data-testid="session-row"][data-session="' + id + '"]' });
  await backToTheList(page);
  await expect(detail).toHaveCount(0);
  await expect(row).toHaveAttribute("data-selected", "true");
  await expect(row).toBeInViewport();
  expect(await scrollTop(), "how far the list stands from its top after Back from the detail").toBeGreaterThan(0);
  await page.waitForTimeout(FRAMES_MS);
  const frames = await placeFrames(page);
  expect(frames.length, "the frames that drew the list anew").toBeGreaterThan(0);
  expect(frames.filter((frame) => !frame.seen), "the frames that drew the list anew without his row in view, of " + JSON.stringify(frames.slice(0, 6))).toEqual([]);

  // The same through the session's pane: the detail, its Pane, the pane's way back, and the detail's.
  await row.getByTestId("row-open").click();
  await expect(detail).toHaveAttribute("data-session", id);
  await page.getByTestId("detail-pane").click();
  await expect(pane).toHaveAttribute("data-session", id);
  await page.getByTestId("pane-back").click();
  await expect(pane).toHaveCount(0);
  await expect(detail).toHaveAttribute("data-session", id);
  await backToTheList(page);
  await expect(detail).toHaveCount(0);
  await expect(row).toHaveAttribute("data-selected", "true");
  await expect(row).toBeInViewport();
  expect(await scrollTop(), "how far the list stands from its top after Back from the pane and the detail").toBeGreaterThan(0);
  // One opening of a pane, by the test's one page: hera served every read of it that was answered.
  expect(seen.statuses.filter((status) => status !== 200), "the reads of a pane that hera did not serve").toEqual([]);
});

// The list's selected row against the heading of its own section, at one moment: what the row opens; how far the
// list's scroller is scrolled; where the row's box begins and where its section's heading ends, in the window,
// which for a host's heading is where its row of the table ends, the rule under its cell with it, since that row
// is what stays; whether the heading stands at the scroller's top, where it stays while its section is under it;
// and whether a press a pixel under the row's top edge, at the row's middle, reaches the row. Null while no row
// under a heading is selected.
interface Selected { row: string; scrolled: number; top: number; headFoot: number; headStays: boolean; reached: boolean }
function selectedStands(page: Page): Promise<Selected | null> {
  return page.evaluate(() => {
    const row = document.querySelector('[data-testid="fleet"] tr[data-row][data-selected="true"]');
    const scroller = row?.closest(".scroll") ?? null, title = row?.closest('[data-testid="fleet-section"]')?.querySelector('[data-testid="fleet-section-title"]') ?? null;
    if (row === null || scroller === null || title === null) return null;
    const head = title.closest("tr") ?? title;
    const box = row.getBoundingClientRect(), over = head.getBoundingClientRect(), hit = document.elementFromPoint(box.left + box.width / 2, box.top + 1);
    return {
      row: row.getAttribute("data-row") ?? "", scrolled: scroller.scrollTop, top: box.top, headFoot: over.bottom,
      headStays: Math.abs(over.top - scroller.getBoundingClientRect().top) < 1, reached: hit !== null && row.contains(hit),
    };
  });
}

// A row that K brings into view from above stands clear of its section's heading (the parity pass, Task 18; W4's
// record). A section's heading stays at the top of the list's scroller while its section is under it, and a row
// brought into view was brought flush with the scroller's top, under that heading: the keys counted it as seen,
// and Return, C or P then acted on a row whose first line John could not read. The scroller brings a row to
// under the heading's height now. In a window so short that the list is taller than its scroller: the list's last
// row is given the focus, which selects it and brings the list to its end; then K, a row at a time, to the
// list's first row, and every row that was brought into view from above while its section's heading stayed at
// the scroller's top stands clear of that heading. And a section that the sidebar's entry brings to the top
// stands at the very top still.
test("aRowBroughtIntoViewFromAboveIsClearOfItsSectionHead", async ({ page }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a keyboard");
  await openFleet(page);
  const rows = page.locator('[data-testid="fleet"] tr[data-row]');
  await expect(rows.first()).toBeVisible();
  const size = page.viewportSize();
  if (size === null) throw new Error("the window has no size");
  await page.setViewportSize({ width: size.width, height: SHORT_WINDOW_PX });
  await expect.poll(() => page.evaluate(() => window.innerHeight)).toBe(SHORT_WINDOW_PX);
  // The rows the keys move over, top to bottom, each by what it opens: a row that the list draws twice is one row to the keys, at its first place.
  const order = await rows.evaluateAll((all) => [...new Set(all.map((row) => row.getAttribute("data-row") ?? ""))]);
  await rows.last().locator("button").first().focus();
  await expect(rows.last()).toHaveAttribute("data-selected", "true");
  const last = await selectedStands(page);
  if (last === null) throw new Error("no row under a heading is selected");
  expect(last.scrolled, "how far the list stands from its top with its last row selected").toBeGreaterThan(0);
  const brought: Selected[] = [];
  for (let place = order.indexOf(last.row); place > 0; place -= 1) {
    const before = await selectedStands(page);
    if (before === null) throw new Error("no row under a heading is selected");
    await page.keyboard.press("k");
    await expect.poll(async () => (await selectedStands(page))?.row, "the row K selects after " + before.row).toBe(order[place - 1]);
    const now = await selectedStands(page);
    if (now !== null && now.scrolled < before.scrolled && now.headStays) brought.push(now);
  }
  const said = "of " + JSON.stringify(brought);
  expect(brought.length, "the rows K brought into view from above under a heading that stays, " + said).toBeGreaterThanOrEqual(BROUGHT_LEAST);
  for (const one of brought) {
    expect(one.top, "where the row of " + one.row + " begins, against its section's heading's foot, " + said).toBeGreaterThanOrEqual(one.headFoot);
    expect(one.reached, "a press at the top of the row of " + one.row + " reaches it, " + said).toBe(true);
  }

  // The room a row is brought clear of is none of a section's: a section that the sidebar's entry brings to the
  // top stands at the scroller's very top, as it did, its own heading being what stays there.
  const topics = page.locator('[data-testid="fleet-section"][data-section="topics"]').getByTestId("fleet-section-title");
  await page.getByTestId("fleet-nav-topics").click();
  await expect(topics).toBeFocused();
  const stands = await topics.evaluate((head) => {
    const scroller = head.closest(".scroll");
    if (scroller === null) throw new Error("the list has no scroller");
    return { head: head.getBoundingClientRect().top, top: scroller.getBoundingClientRect().top, scrolled: scroller.scrollTop, most: scroller.scrollHeight - scroller.clientHeight };
  });
  expect(stands.scrolled, "the list can be brought as far as its section of topics, of " + JSON.stringify(stands)).toBeLessThan(stands.most);
  expect(stands.scrolled, "the list moved to its section of topics, of " + JSON.stringify(stands)).toBeGreaterThan(0);
  expect(Math.abs(stands.head - stands.top), "how far the section's heading stands from the scroller's top, of " + JSON.stringify(stands)).toBeLessThan(1);
});

test("theDashboardMeetsSectionEightsRulesForControlsAndGrey", async ({ page }) => {
  test.setTimeout(SECTION8_MS);
  await openFleet(page);
  const rows = page.getByTestId("session-row"), grey = page.locator('[data-testid="session-row"][data-grey="true"]');
  await expect(rows.first()).toBeVisible();

  // Every button of the list is a control's least height for the page's pointer: a finger's where it is coarse.
  const least = await leastTarget(page);
  expect(await page.evaluate(shortButtons, least), "the buttons of the list under " + String(least) + " CSS pixels tall").toEqual([]);

  // Tab, from the search on, reaches every session's row through its own control, whose name is the row's own words.
  const sessions = await rows.evaluateAll((all) => all.map((row) => row.getAttribute("data-session") ?? ""));
  const stops = await page.getByTestId("fleet").locator("button, input").count();
  await page.getByTestId("fleet-search").focus();
  const reached: string[] = [];
  for (let presses = 0; presses <= stops; presses += 1) {
    await page.keyboard.press("Tab");
    const focused = await page.evaluate(focusedRow);
    // The last row is the document's last stop. The press after it leaves the document, but for Firefox as Playwright drives it, where it leaves the focus on that
    // row (CC-209; support/parity.ts, tabStops): the round is over either way.
    if (!focused.inList || (focused.session !== null && focused.session === reached.at(-1))) break;
    if (focused.session === null) continue;
    reached.push(focused.session);
    expect(focused.name, "the accessible name of the control of the row of " + focused.session).toContain(focused.words ?? "");
    expect(focused.words).not.toBe("");
  }
  expect([...reached].sort(), "the session rows that Tab reached").toEqual([...sessions].sort());

  // The strip is in the page, and a reader's software hears what it comes to say: its role makes it a region that
  // speaks politely, and it says no `aria-live` besides (src/ui/item/Strip.tsx).
  await expect(page.getByTestId("strip")).toHaveCount(1);
  await expect(page.getByTestId("strip")).toHaveAttribute("role", "status");
  await expect(page.getByTestId("strip")).not.toHaveAttribute("aria-live");

  // For a reader who asked for less motion, opening a detail runs nothing longer than the look's shortest cross-fade.
  await page.emulateMedia({ reducedMotion: "reduce" });
  try {
    await page.evaluate(noteMotion, { name: MOTION, endless: ENDLESS });
    await openSession(page, IDLE);
    await waitedOut(page, REDUCED_MOST_MS);
    expect(Math.max(0, ...await page.evaluate(motionNoted, { name: MOTION, endless: ENDLESS })), "the longest motion as the detail opened, in ms")
      .toBeLessThanOrEqual(REDUCED_MOST_MS);
    await backToTheList(page);
    await expect(page.getByTestId("session-detail")).toHaveCount(0);
  } finally {
    await page.emulateMedia({ reducedMotion: null });
  }

  // A remote that cannot be reached greys its sessions' rows; a grey reason meets the floor of a text against what
  // it is drawn on, in the light scheme and in the dark.
  try {
    setFleet(["--remote", REMOTE, "reachable=false"]);
    await expect(grey.first()).toBeAttached({ timeout: REMOTE_WAIT_MS });
    const reason = grey.first().getByTestId("session-reason");
    const backgrounds: string[] = [];
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      const read = await reason.evaluate(coloursOf);
      backgrounds.push(read.background);
      expect(await ratioOf(page, read.colour, read.background), colorScheme + ": a grey reason, " + read.colour + " on " + read.background).toBeGreaterThanOrEqual(TEXT_FLOOR);
    }
    expect(new Set(backgrounds).size, "the two schemes draw the row on two backgrounds: " + backgrounds.join(", ")).toBe(2);
  } finally {
    // The fleet first, which waits for nothing: a test that its timeout ended still puts the remote within reach.
    restoreFleet();
    await page.emulateMedia({ colorScheme: null });
  }
  // The remote is within reach again, for the tests after this one.
  await expect(grey).toHaveCount(0, { timeout: REMOTE_WAIT_MS });
});

test("row17NothingOfTheFleetIsInAnyStore", async ({ page }) => {
  await openFleet(page);
  // The lines of rows that only the fleet's reads bring are read: such a row is brought on screen, and its line awaited.
  const shell = sessionRow(page, "dev-doorbell");
  await shell.scrollIntoViewIfNeeded();
  await expect(shell.getByTestId("session-last")).toHaveText(LAST_LINE, { timeout: LIVE_WAIT_MS });
  const only = (await lastFleet(page)).sessions.filter((one) => one.title !== null && FLEET_ONLY_TITLES.includes(one.title));
  expect(only.map((one) => one.title).sort(), "the sessions that only the fleet's reads bring").toEqual([...FLEET_ONLY_TITLES].sort());
  const said = only.flatMap((one) => [...(saidServed.get(one.id) ?? [])]).map((line) => line.slice(0, SAID_HEAD));
  expect(said.length, "the said lines hera served this file's pages for those sessions").toBeGreaterThanOrEqual(1);

  // A detail with a doing line and a last response, so that the model holds a detail too; and the page loaded again on it.
  const id = await openSession(page, WORKFLOW);
  await expect(page.getByTestId("detail-doing")).toBeVisible({ timeout: LIVE_WAIT_MS });
  await expect(page.getByTestId("last-response")).toBeVisible({ timeout: LIVE_WAIT_MS });
  await paced(page);
  await page.reload();
  await expect(page.getByTestId("session-detail")).toHaveAttribute("data-session", id, { timeout: LIVE_WAIT_MS });
  await expect(page.getByTestId("last-response")).toBeVisible({ timeout: LIVE_WAIT_MS });

  // Everything the page keeps: every store, the cache storage, the title, the address and the entry's state.
  const kept = await dump(page);
  for (const text of [...FLEET_ONLY_TITLES, ...FLEET_ONLY_TEXTS, ...said]) expect(kept, "what the page keeps holds: " + text).not.toContain(text);

  // The entry's state holds the format's number, an identifier and the client's own word, and nothing else.
  expect(id).toMatch(SESSION_ID);
  expect(await state(page)).toEqual({ v: 1, session_id: id, view: "session" });
});
