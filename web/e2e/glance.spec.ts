// The fleet at a glance under an Inbox that lists nothing (John's word of 2026-12-04, J158; src/core/stream/glance.ts,
// src/ui/stream/FleetGlance.tsx), in a browser, against the fixture fleet: "Once I finish answering all items in the
// inbox, and it takes me to a relatively blank screens, I'd like to see a one-line-per-session summary of the
// current health of my entire fleet: Green if it's currently working; yellow if it's waiting on something, is
// paused, or is presently asking a question; red if the goal is showing as "blocked"; and gray if it's inactive and
// not presently in any of those states."
//
// Each case stands on a device of its own whose Inbox lists only what the case itself declares (`ownList`), so
// that the list is empty when the case means it to be, whatever the fleet's own sessions ask meanwhile; the fleet
// itself is hera's, read by the page as it stands: the summary's lines are held against the snapshot hera served
// that page (`lastFleet`), by a table of colours that is the test's own. The fixture fleet holds every colour:
// sessions that work, that ask, that are limited or stale, two in error, and those at rest and stopped. A
// conductor's session has no line (J160): the fixture has four, the director's and two stewards' among them.
// The list of a case's own and the summary's locator are support/glancePage.ts's, which e2e/glance-links.spec.ts shares.
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { expect, LIVE_WAIT_MS, pairIn, takeLines, test, UNAUTHORIZED_LINE } from "./fixtures";
import { declaredPoll, KEEP, PROSE } from "./support/appPage";
import { objectOf } from "./support/digest";
import { restoreFleet, setFleet } from "./support/fleetPage";
import { boxes, glanceOf, lineOf as lineTitled, linkOf, ownList, saidOf, standIn, takeMessages } from "./support/glancePage";
import { uniqueName } from "./support/gateway";
import { alter, HAND_MS, openStream, option, rowButton, rowOf, ROW_WAIT_MS } from "./support/page";

const GLANCE_TEST_MS = 240_000;
// How long hera may take to list a session that `dev-fleet set` changed, and the page to read that: some 15 s for a
// session of hera's own, and up to a minute for a remote's reach (the gateway's README, its development section).
const LISTED_WAIT_MS = 90_000;
// The session the fixture fleet keeps at its prompt for a test to change, and the remote whose reach a test sets.
const IDLE = "dev-idle", REMOTE = "dev-remote";
// The longest the line of an empty Inbox may stand alone before the summary's first line, on the fixture fleet: a
// read of the fleet on the same machine takes some tens of milliseconds, and a second is a load's worth more.
const ALONE_MS = 1_000;
// A second of the page's tick.
const TICK_MS = 1_000;
// Ten minutes, the time after which a page on screen once let go of its Positron text for want of input (until J208).
const TEN_MINUTES_MS = 600_000;
// How long the page may take to clear the pane of an item that an empty Inbox no longer lists (INBOX_ZERO_CLEAR_MS, and a write's own time).
const CLEARED_WAIT_MS = 30_000;

// The colour of each status hera serves (C3.8), as John's word has it: the test's own table.
const COLOUR: Record<string, string> = {
  working: "green", needs_you: "yellow", limited: "yellow", paused: "yellow", stale: "yellow", unreachable: "yellow", error: "red", idle: "grey", stopped: "grey",
};
const ORDER = ["red", "yellow", "green", "grey"];

// For every page of `context` loaded from now on: when the line of an empty Inbox was first in the document, and
// when the summary's first line was, each by the page's own clock, for the case that says how long the one stood
// without the other.
async function timed(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const seen: { clear: number | null; line: number | null } = { clear: null, line: null };
    Reflect.set(window, "__glanceTimes", seen);
    const look = (): void => {
      if (seen.clear === null && document.querySelector('[data-testid="stream-clear"]') !== null) seen.clear = performance.now();
      if (seen.line === null && document.querySelector('[data-testid="fleet-glance-line"]') !== null) seen.line = performance.now();
    };
    const watch = (): void => {
      new MutationObserver(look).observe(document.documentElement, { subtree: true, childList: true });
      look();
    };
    if (document.documentElement === null) document.addEventListener("DOMContentLoaded", watch);
    else watch();
  });
}

// Where the summary stands, drawn once: in one column in the list, under the line of an empty Inbox; beside a
// detail, in two columns and in three, in the detail's pane, which is the blank he is left at there, and not in
// the list's column. `[in the list, in the detail]`.
async function stands(page: Page): Promise<[number, number]> {
  return [await page.locator('[data-testid="list"] [data-testid="fleet-glance"]').count(), await page.locator('[data-testid="detail"] [data-testid="fleet-glance"]').count()];
}

// The summary's lines as drawn: each line's colour, title and host, in the order they stand.
function drawn(page: Page): Promise<[string | null, string, string][]> {
  return page.locator('[data-testid="fleet-glance-line"]').evaluateAll((lines) => lines.map((line) => [line.getAttribute("data-colour"),
    line.querySelector(".glance-title")?.textContent ?? "", line.querySelector(".glance-host")?.textContent ?? ""]));
}

// A session of a snapshot hera served a page, as far as the summary reads it, each value as hera sent it.
// `goal` is the goal's state; and `waits` says that the goal has a wait scheduled, as its `wait` holds one (CC-153).
interface Served { id: string; title: string | null; host: string; status: string; role: string | null; goal: string | null; waits: boolean }

// The newest snapshot hera served each page that `noteFleet` was called for (GET /v1/fleet, her 200s alone); and
// its sessions, once one came. As support/fleetPage.ts keeps them, with each session's `role` besides, which the
// summary reads and that file does not.
const snapshots = new WeakMap<Page, { newest: Promise<unknown> | null }>();
function noteFleet(page: Page): void {
  if (snapshots.has(page)) return;
  const kept: { newest: Promise<unknown> | null } = { newest: null };
  snapshots.set(page, kept);
  page.on("response", (response) => {
    if (response.request().method() !== "GET" || new URL(response.url()).pathname !== "/v1/fleet" || response.status() !== 200) return;
    const body: Promise<unknown> = response.json();
    body.catch(() => undefined);
    kept.newest = body;
  });
}
async function lastFleet(page: Page): Promise<{ sessions: Served[] }> {
  const newest = snapshots.get(page)?.newest ?? null;
  if (newest === null) throw new Error("hera has served the page no snapshot yet, or its snapshots are not noted");
  const sessions = objectOf(await newest)["sessions"];
  if (!Array.isArray(sessions)) throw new Error("the snapshot holds no sessions");
  const text = (value: unknown): string | null => (typeof value === "string" ? value : null);
  return { sessions: sessions.map((one: unknown): Served => {
    const session = objectOf(one);
    const goal = session["goal"];
    return { id: String(session["id"]), title: text(session["title"]), host: String(session["host"]), status: String(session["status"]), role: text(session["role"]),
      goal: typeof goal === "object" && goal !== null ? text(objectOf(goal)["state"]) : null,
      waits: typeof goal === "object" && goal !== null && typeof objectOf(goal)["wait"] === "object" && objectOf(goal)["wait"] !== null };
  }) };
}

// The colour of a served session, by the test's own reading of John's words: a goal that reads blocked, or has
// failed, is red whatever the status says; one that is paused or out of its budget, or active with a wait scheduled
// (his choice of 2026-12-06, "Scheduled wait shows yellow"), is yellow, unless the status is red; and else the
// status's own colour.
function colourOf(one: Pick<Served, "status" | "goal" | "waits">): string {
  const byStatus = COLOUR[one.status] ?? "grey";
  if (one.goal === "blocked" || one.goal === "failed") return "red";
  return (one.goal === "paused" || one.goal === "budget_limited" || (one.goal === "active" && one.waits)) && byStatus !== "red" ? "yellow" : byStatus;
}

// The lines that `sessions`, a snapshot hera served, come to: one a session, by colour and then by title. But for
// the director's, a steward's and any other conductor's, which have none (J160, John's word of 2026-12-04: "The
// conductors and stewards almost never actually 'need' me. Don't show them in the status list.").
function expected(sessions: readonly Served[]): [string, string, string][] {
  const lines = sessions.filter((one) => one.role === null).map((one): [string, string, string, string] => [colourOf(one), one.title ?? one.id, one.host, one.id]);
  lines.sort((a, b) => ORDER.indexOf(a[0]) - ORDER.indexOf(b[0]) || a[1].localeCompare(b[1]) || a[3].localeCompare(b[3]));
  return lines.map(([colour, title, host]) => [colour, title, host]);
}

test("theFleetStandsAtAGlanceUnderAnInboxAnsweredThrough", async ({ fresh }, info) => {
  test.setTimeout(GLANCE_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const mine = "Keep the fixture glance of " + info.project.name + " at " + String(Date.now());
  await ownList(fresh, mine);
  await timed(fresh);
  const { page } = await pairIn(fresh, uniqueName("glance"));
  noteFleet(page);
  await openStream(page);
  const clear = page.getByTestId("stream-clear");
  await expect(clear).toBeVisible({ timeout: ROW_WAIT_MS });

  // On a fresh open of an Inbox that lists nothing, with no Fleet opened before it.
  await expect(glanceOf(page), "the summary under an empty Inbox").toBeVisible({ timeout: LIVE_WAIT_MS });
  // How long the line of an empty Inbox stood alone before the summary's first line came: one read of the fleet, begun as the line is drawn.
  const alone = await page.evaluate(() => {
    const seen = Reflect.get(window, "__glanceTimes") as { clear: number | null; line: number | null };
    return seen.clear === null || seen.line === null ? null : Math.round(seen.line - seen.clear);
  });
  info.annotations.push({ type: "measured", description: "ms from the line of an empty Inbox to the summary's first line: " + String(alone) });
  expect(alone !== null && alone < ALONE_MS, "the line of an empty Inbox stood alone for " + String(alone) + " ms").toBe(true);
  expect(await stands(page), "drawn once: in the list in one column, in the detail's pane beside one").toEqual(phone ? [1, 0] : [0, 1]);
  if (phone) {
    const line = await clear.boundingBox(), summary = await glanceOf(page).boundingBox();
    expect((summary?.y ?? 0) >= (line?.y ?? 0) + (line?.height ?? 0) - 0.5, "under the line of an empty Inbox").toBe(true);
  }
  await expect.poll(async () => drawn(page), "a line a session, each its colour").toEqual(expected((await lastFleet(page)).sessions));
  // But for the conductors' sessions, the director's and the stewards' among them, which have none (J160); and the head counts the lines that are drawn.
  const led = (await lastFleet(page)).sessions.filter((one) => one.role !== null), titles = (await drawn(page)).map(([, title]) => title);
  expect(led.length, "the fixture fleet's conductors' sessions").toBeGreaterThanOrEqual(3);
  expect(led.filter((one) => titles.includes(one.title ?? one.id)), "a conductor's session with a line").toEqual([]);
  const head = (await page.getByTestId("fleet-glance-head").textContent()) ?? "";
  expect((head.match(/\d+/g) ?? []).reduce((sum, one) => sum + Number(one), 0), "the head's counts: " + head).toBe(titles.length);

  // An item arrives. In one column the summary leaves, since the list it stands in has a row, and comes back when the item is answered. Beside
  // the list it stays where it stands until he opens something (John's J201 of 2026-12-09: "do not change the view of the items with their
  // statuses. I haven't selected one of the new items from the inbox yet"); until then this case held that it left there too.
  const first = declaredPoll(mine + ", its first row?");
  const row = rowOf(page, first);
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(glanceOf(page), phone ? "no summary under a list that has a row" : "the summary stays beside the list though an item came").toHaveCount(phone ? 0 : 1);
  expect(await stands(page)).toEqual(phone ? [0, 0] : [0, 1]);
  const keep = rowButton(row, "answer:A");
  await expect(keep).toHaveText(KEEP);
  await expect(keep).toBeEnabled({ timeout: ROW_WAIT_MS });
  await page.waitForTimeout(HAND_MS);
  if (phone) await keep.tap();
  else await keep.click();
  await expect(page.getByTestId("strip-line")).toHaveText("Answered " + KEEP + " \u00B7 " + PROSE);
  await expect(row).toHaveCount(0);
  await expect(clear).toBeVisible();
  await expect(glanceOf(page), "the summary, once the Inbox is answered through").toBeVisible({ timeout: LIVE_WAIT_MS });
  await expect.poll(async () => drawn(page)).toEqual(expected((await lastFleet(page)).sessions));
  expect(await stands(page)).toEqual(phone ? [1, 0] : [0, 1]);
});

// Beside a detail the last item is answered on its own screen, in the detail's pane, and that is the screen the
// page then clears (J138): the summary comes there by itself, in the blank he is left at, a few seconds after the
// answer. The desktop projects, where a detail stands beside the list.
test("besideAListTheSummaryComesInThePaneThatTheLastAnswerEmptied", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a detail beside the list");
  test.setTimeout(GLANCE_TEST_MS);
  const mine = "Keep the fixture glance of " + info.project.name + " in its pane at " + String(Date.now());
  await ownList(fresh, mine);
  const { page } = await pairIn(fresh, uniqueName("glance"));
  await openStream(page);
  await expect(page.getByTestId("stream-clear")).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(glanceOf(page)).toBeVisible({ timeout: LIVE_WAIT_MS });
  const only = declaredPoll(mine + ", its one row?");
  const row = rowOf(page, only);
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  // The item has come and he has opened nothing: the summary stays in the pane (J201; until then this case held that it left as the row came).
  await expect(glanceOf(page), "the summary stays beside the list though an item came").toHaveCount(1);
  expect(await stands(page)).toEqual([0, 1]);
  // Opened beside the list, and answered there.
  await row.getByTestId("row-open").click();
  const item = page.getByTestId("item");
  await expect(item).toHaveAttribute("data-item", only);
  await expect(glanceOf(page), "no summary while an item's screen has the pane").toHaveCount(0);
  const keep = option(page, "A");
  await expect(keep).toBeEnabled({ timeout: ROW_WAIT_MS });
  await page.waitForTimeout(HAND_MS);
  await keep.click();
  await expect(row).toHaveCount(0);
  await expect(page.getByTestId("stream-clear")).toBeVisible();
  // The pane is cleared by the page, and the summary stands in it.
  await expect(item, "the item's screen is cleared from the pane").toHaveCount(0, { timeout: CLEARED_WAIT_MS });
  await expect(glanceOf(page), "the summary, in the pane the last answer emptied").toBeVisible({ timeout: LIVE_WAIT_MS });
  expect(await stands(page)).toEqual([0, 1]);
});

// John, 2026-12-09 (J201): "If I've answered everything in the inbox and then I see the list of sessions with their status
// icons, and then a new item appears in the inbox, do not change the view of the items with their statuses. I haven't
// selected one of the new items from the inbox yet, so I want to stay on the list of items so that I can click Resume or Y
// as I wish. Only when I have clicked a newly appearing inbox item should my view on the right change, and then I would
// lose my list of sessions with the icons." Beside the list, in three columns and in two: the Inbox reads clear and the
// summary stands in the pane, with a paused Pi session's two links (its goal and its tool stood in, and its message taken
// in hera's place, as e2e/glance-links.spec.ts has it). A new item comes to the list: the summary stays, no part of any
// line of it stands elsewhere than it stood, to a hundredth of a pixel, and a press of Resume is taken and sends its
// command. He opens the item: its screen has the pane, and the summary is gone. He answers it, the list reads clear, and
// the page clears the pane: the summary is back.
test("besideAListTheSummaryStaysThoughAnItemComesUntilHeOpensItAndItsLinksTakeAPressMeanwhile", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a detail beside the list");
  test.setTimeout(GLANCE_TEST_MS);
  const mine = "Keep the fixture glance of " + info.project.name + " held at " + String(Date.now());
  await ownList(fresh, mine);
  const { page } = await pairIn(fresh, uniqueName("glance"));
  // The fleet's sessions are held as hera first served them: dev-prose answers each poll of this case, and its line would change with it.
  const standing = await standIn(page, new Map([[IDLE, { tool: "pi", goal: "paused" }]]), true);
  const { taken, end } = await takeMessages(page);
  try {
    for (const [width, layout] of [[1440, "three"], [900, "two"]] as const) {
      await page.setViewportSize({ width, height: 900 });
      await openStream(page);
      await expect(page.getByTestId("app")).toHaveAttribute("data-layout", layout);
      await expect(page.getByTestId("stream-clear")).toBeVisible({ timeout: ROW_WAIT_MS });
      await expect(glanceOf(page)).toBeVisible({ timeout: CLEARED_WAIT_MS });
      const line = lineTitled(page, IDLE);
      await expect(linkOf(line, "resume")).toBeVisible({ timeout: LIVE_WAIT_MS });
      await expect(saidOf(line), layout + ": the line says nothing of an earlier press").toHaveText("", { timeout: 25_000 });
      expect(await stands(page), layout).toEqual([0, 1]);
      const stood = await boxes(page);

      // A new item comes to the list: the summary stays, and no part of any line has moved.
      const came = declaredPoll(mine + ", in " + layout + " columns?");
      const row = rowOf(page, came);
      await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
      await page.waitForTimeout(HAND_MS);
      expect(await stands(page), layout + ": the summary, with a row in the list").toEqual([0, 1]);
      expect(await boxes(page), layout + ": every part of every line of the summary, with a row in the list").toEqual(stood);

      // Its links take a press meanwhile.
      const sent = taken.length;
      await linkOf(line, "resume").click();
      await expect(saidOf(line), layout).toHaveText("Sent", { timeout: LIVE_WAIT_MS });
      expect(taken.slice(sent).map((one) => [one.chat, one.body["text"], one.body["as_command"]]), layout).toEqual([["chat:" + (standing.ids.get(IDLE) ?? ""), "/goal-resume", true]]);
      await expect(row, layout + ": the item is a row still").toBeVisible();
      expect(await stands(page), layout).toEqual([0, 1]);

      // He opens the item: its screen has the pane. He answers it: the list reads clear, the pane is cleared, and the summary is back.
      await row.getByTestId("row-open").click();
      const item = page.getByTestId("item");
      await expect(item).toHaveAttribute("data-item", came);
      await expect(glanceOf(page), layout + ": no summary while an item's screen has the pane").toHaveCount(0);
      const keep = option(page, "A");
      await expect(keep).toBeEnabled({ timeout: ROW_WAIT_MS });
      await page.waitForTimeout(HAND_MS);
      // hera's 202 to his answer, awaited from before the press (below).
      const accepted = page.waitForResponse((response) => response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/answer") && response.status() === 202,
        { timeout: CLEARED_WAIT_MS });
      await keep.click();
      await expect(row).toHaveCount(0);
      await expect(page.getByTestId("stream-clear")).toBeVisible();
      await expect(item, layout + ": the item's screen is cleared from the pane").toHaveCount(0, { timeout: CLEARED_WAIT_MS });
      await expect(glanceOf(page), layout + ": the summary is back").toBeVisible({ timeout: LIVE_WAIT_MS });
      expect(await stands(page), layout).toEqual([0, 1]);
      // hera has the answer before the page is loaded anew for the next layout: her 202 to its call is awaited. The wait for the item's screen
      // to clear no longer covers that. Until J206 the screen was cleared only once the hold and the delivery were over, some six seconds on;
      // since then it is cleared at the press, some 14 ms on, and a page loaded anew that soon has not yet made the answer's call (three loads
      // of four, 2026-12-09): the row was then a row still, and the next layout's list never read clear.
      await accepted;
      // And she has delivered it: the next layout declares a new question for dev-prose, which asks one at a time, and one declared inside the
      // hold of the answer to the question before would take that question's place and leave the answer undelivered.
      await expect(page.getByTestId("strip-line"), layout + ": his answer is recorded").toHaveText("\u2713 Recorded", { timeout: CLEARED_WAIT_MS });
    }
  } finally {
    await end();
    await standing.end();
  }
});

// An empty Inbox of the test's own on `fresh`, with the summary drawn: the page, live, on the stream.
async function atTheSummary(fresh: BrowserContext, mine: string): Promise<Page> {
  await ownList(fresh, mine);
  const { page } = await pairIn(fresh, uniqueName("glance"));
  noteFleet(page);
  await openStream(page);
  await expect(page.getByTestId("stream-clear")).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(glanceOf(page)).toBeVisible({ timeout: LIVE_WAIT_MS });
  return page;
}

// The line of the session titled `title`: its colour and its place among the lines, null while none is drawn.
async function lineOf(page: Page, title: string): Promise<[string | null, number] | null> {
  const lines = await drawn(page), at = lines.findIndex(([, named]) => named === title);
  const found = lines[at];
  return found === undefined ? null : [found[0], at];
}

// Every control of the page, with its box: what a pointer can press, wherever it stands.
function controls(page: Page): Promise<unknown[]> {
  return page.evaluate(() => [...document.querySelectorAll('a[href], button, input, select, textarea, summary, [role="button"], [tabindex]')].map((one) => {
    const box = one.getBoundingClientRect();
    return [one.getAttribute("data-testid") ?? one.tagName, Math.round(box.left * 100) / 100, Math.round(box.top * 100) / 100, Math.round(box.width * 100) / 100, Math.round(box.height * 100) / 100];
  }));
}

// A session whose status changes while he looks at the summary changes its line's colour and its place, with no
// Fleet opened and nothing pressed: the summary is a view of the fleet, read at hera's frame. The fixture's
// dev-idle is set to run a turn: its line, grey among those at rest, turns green and stands among those that work;
// every line is again what hera served; and no control of the page stands anywhere but where it stood, the
// navigation's entries and the list's bar among them. Lines only: nothing of the summary takes a press, so a line
// that moves under a mouse at rest moves no control under it. The fleet is put back as it began.
test("aSessionThatBeginsToWorkTurnsItsLineAndMovesNoControl", async ({ fresh }, info) => {
  test.setTimeout(GLANCE_TEST_MS);
  const page = await atTheSummary(fresh, "Keep the fixture glance of " + info.project.name + " still at " + String(Date.now()));
  restoreFleet();
  await expect.poll(async () => (await lineOf(page, IDLE))?.[0], { message: IDLE + " at its prompt", timeout: LISTED_WAIT_MS }).toBe("grey");
  const before = await lineOf(page, IDLE), stood = await controls(page);
  expect(stood.length, "the page's controls, the navigation's among them").toBeGreaterThanOrEqual(5);
  // A mouse at rest on the line that is about to move, in the desktop projects.
  if (!info.project.name.endsWith("-phone")) {
    const box = await page.locator('[data-testid="fleet-glance-line"]').nth(before?.[1] ?? 0).boundingBox();
    if (box !== null) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  }
  try {
    setFleet([IDLE, "status=running", "substate=running"]);
    await expect.poll(async () => (await lineOf(page, IDLE))?.[0], { message: IDLE + "'s line, once it runs a turn", timeout: LISTED_WAIT_MS }).toBe("green");
    const after = await lineOf(page, IDLE);
    expect((after?.[1] ?? 99) < (before?.[1] ?? 0), "it stands higher, among those that work: " + JSON.stringify([before, after])).toBe(true);
    await expect.poll(async () => drawn(page), "every line is what hera served").toEqual(expected((await lastFleet(page)).sessions));
    expect(await controls(page), "no control of the page moved").toEqual(stood);
    expect(await stands(page)).toEqual(info.project.name.endsWith("-phone") ? [1, 0] : [0, 1]);
  } finally {
    restoreFleet();
  }
});

// At 390 px, the phone's width, in every project: the summary scrolls nothing sideways, and a line whose title is
// longer than its room cuts the title by the ellipsis and keeps the word and the host whole beside it. The fleet
// as hera served it, with dev-idle's title made a long one on the answer of the page's own read.
test("at390PxNoLineScrollsSidewaysAndALongTitleIsCutBeforeItsWordAndHost", async ({ fresh }, info) => {
  test.setTimeout(GLANCE_TEST_MS);
  const long = "a-session-whose-title-is-far-longer-than-a-phone-is-wide-" + "and-then-some-".repeat(4) + "end";
  const mine = "Keep the fixture glance of " + info.project.name + " narrow at " + String(Date.now());
  await ownList(fresh, mine);
  const { page } = await pairIn(fresh, uniqueName("glance"));
  await page.setViewportSize({ width: 390, height: 844 });
  const endFleet = await alter(page, "**/v1/fleet*", (json) => {
    const fleet = objectOf(json);
    return { ...fleet, sessions: (Array.isArray(fleet["sessions"]) ? fleet["sessions"] as unknown[] : []).map((one) => (objectOf(one)["title"] === IDLE ? { ...objectOf(one), title: long } : one)) };
  });
  try {
    await openStream(page);
    await expect(page.getByTestId("stream-clear")).toBeVisible({ timeout: ROW_WAIT_MS });
    await expect(glanceOf(page)).toBeVisible({ timeout: LIVE_WAIT_MS });
    expect(await stands(page), "one column at 390 px: in the list").toEqual([1, 0]);
    const line = page.locator('[data-testid="fleet-glance-line"]').filter({ hasText: long });
    await expect(line).toHaveCount(1);
    const read = await line.evaluate((own) => {
      const part = (name: string): { left: number; right: number; cut: boolean; overflow: string } => {
        const el = own.querySelector(name) as HTMLElement, box = el.getBoundingClientRect();
        return { left: box.left, right: box.right, cut: el.scrollWidth > el.clientWidth, overflow: getComputedStyle(el).textOverflow };
      };
      const scroller = own.closest(".scroll");
      return { title: part(".glance-title"), word: part(".glance-word"), host: part(".glance-host"), width: window.innerWidth,
        page: [document.documentElement.scrollWidth, document.documentElement.clientWidth], list: scroller === null ? null : [scroller.scrollWidth, scroller.clientWidth] };
    });
    expect(read.width).toBe(390);
    expect([read.title.cut, read.title.overflow], "the title is cut, by the ellipsis: " + JSON.stringify(read)).toEqual([true, "ellipsis"]);
    expect([read.word.cut, read.host.cut], "the word and the host are whole").toEqual([false, false]);
    expect(read.word.left >= read.title.right - 0.5 && read.host.left >= read.word.right - 0.5 && read.host.right <= 390, "title, word, host, in that order, inside the window: " + JSON.stringify(read)).toBe(true);
    expect(read.host.right - read.host.left > 10 && read.word.right - read.word.left > 10, "each has its room").toBe(true);
    expect([(read.page[0] ?? 1) <= (read.page[1] ?? 0), read.list !== null && (read.list[0] ?? 1) <= (read.list[1] ?? 0)], "nothing scrolls sideways: " + JSON.stringify(read)).toEqual([true, true]);
    // And no line of the summary reaches past the window.
    expect(await page.locator('[data-testid="fleet-glance-line"]').evaluateAll((lines) => Math.max(...lines.map((one) => one.getBoundingClientRect().right)))).toBeLessThanOrEqual(390);
    // A fleet of more lines than the list is tall scrolls with the list: at its end the last line stands whole over the list's foot.
    const foot = await page.locator('[data-testid="fleet-glance-line"]').last().evaluate((last) => {
      const scroller = last.closest(".scroll");
      if (scroller === null) return null;
      scroller.scrollTop = scroller.scrollHeight;
      return [last.getBoundingClientRect().bottom, scroller.getBoundingClientRect().bottom];
    });
    expect(foot !== null && (foot[0] ?? 1) <= (foot[1] ?? 0) + 0.5, "the last line, with the list at its end: " + JSON.stringify(foot)).toBe(true);
  } finally {
    await endFleet();
  }
});

// A line as of an old listing is dimmed, and says its colour all the same: the fixture's remote is put out of
// reach, hera marks its host so, and its two sessions read unreachable, yellow, as of that host's last listing
// (`data-old`, drawn at less than its whole strength); the lines of hera's own sessions are not. The fleet is put
// back as it began.
test("aLineOfAHostOutOfReachIsYellowAndDimmedAsOfItsLastListing", async ({ fresh }, info) => {
  test.setTimeout(GLANCE_TEST_MS);
  const page = await atTheSummary(fresh, "Keep the fixture glance of " + info.project.name + " honest at " + String(Date.now()));
  // The lines of the sessions on `host`: each one's colour, whether it is marked old, and how strongly it is drawn.
  const on = (host: string): Promise<[string | null, boolean, number][]> => page.locator('[data-testid="fleet-glance-line"]').evaluateAll((lines, named) => lines
    .filter((line) => line.querySelector(".glance-host")?.textContent === named)
    .map((line) => [line.getAttribute("data-colour"), line.hasAttribute("data-old"), Number(getComputedStyle(line).opacity)]), host);
  restoreFleet();
  await expect.poll(async () => (await on(REMOTE)).map(([, old]) => old), { message: "the remote's sessions, within reach", timeout: LISTED_WAIT_MS }).toEqual([false, false]);
  try {
    setFleet(["--remote", REMOTE, "reachable=false"]);
    await expect.poll(async () => (await on(REMOTE)).map(([colour, old]) => [colour, old]), { message: "the remote's sessions, out of reach", timeout: LISTED_WAIT_MS })
      .toEqual([["yellow", true], ["yellow", true]]);
    for (const [, , strength] of await on(REMOTE)) expect(strength, "a dimmed line").toBeLessThan(1);
    const heras = await on("hera");
    expect(heras.length).toBeGreaterThan(10);
    expect(heras.filter(([, old, strength]) => old || strength < 1), "no line of hera's own sessions is dimmed").toEqual([]);
  } finally {
    restoreFleet();
  }
});

// Ten idle minutes of a page on screen take nothing away (J208, John's choice of 2026-12-09, "Never drop it while
// visible": "while the page is on screen, work-session rows keep their full text and buttons however long you are
// away"): the summary, which names every session, stands beside the clear list where it stood, every line of it,
// and the list's own line reads as it read. No input is made. The summary is a view of the fleet still: dev-idle
// is set to run a turn after the ten minutes, and its line turns green with nothing pressed. The clock is the
// test's own, moved on ten idle minutes and set back to the time it is (as e2e/stable.spec.ts has it); whether
// the summary was ever away meanwhile is noted in the page, at each change of its document. A page that is not
// idle goes on reading the fleet, and a read it signs while its clock is ten minutes on is one hera refuses: that
// line of the console is this case's own doing. The fleet is put back as it began.
test("tenIdleMinutesLeaveTheSummaryStandingBesideAClearListAndItGoesOnFollowingTheFleet", async ({ fresh, guard }, info) => {
  test.setTimeout(GLANCE_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  await fresh.clock.install();
  const page = await atTheSummary(fresh, "Keep the fixture glance of " + info.project.name + " idle at " + String(Date.now()));
  restoreFleet();
  await expect.poll(async () => (await lineOf(page, IDLE))?.[0], { message: IDLE + " at its prompt", timeout: LISTED_WAIT_MS }).toBe("grey");
  // Every line as hera serves it, the lines and her last snapshot read at one look: the fleet was put back a moment ago, and settles.
  const asServed = (when: string): Promise<void> => expect.poll(async () => JSON.stringify(await drawn(page)) === JSON.stringify(expected((await lastFleet(page)).sessions)),
    { message: "each line as hera serves it, " + when, timeout: LISTED_WAIT_MS }).toBe(true);
  await asServed("before the ten minutes");
  const clear = page.getByTestId("stream-clear");
  // The list's line, without the time of its last sync, which a sync moves on.
  const line = (await clear.innerText()).split(" \u00B7 ")[0] ?? "", titles = (await drawn(page)).map(([, title]) => title).sort(), at = await glanceOf(page).boundingBox();
  try {
    // In the page: whether the summary is ever away from now on, looked for at each change of the document.
    await page.evaluate(() => {
      const look = (): void => {
        if (document.querySelector('[data-testid="fleet-glance"]') === null) Reflect.set(window, "__glanceAway", true);
      };
      new MutationObserver(look).observe(document.body, { subtree: true, childList: true });
      look();
    });
    // Ten idle minutes by the page's clock, and the clock set back to the time it is; then the time of some ticks of the session's.
    await page.clock.fastForward(TEN_MINUTES_MS + 5_000);
    await page.clock.setSystemTime(new Date());
    await page.waitForTimeout(3 * TICK_MS);
    expect(await page.evaluate(() => Reflect.get(window, "__glanceAway") === true), "whether the summary was ever away").toBe(false);
    await expect(glanceOf(page)).toBeVisible();
    expect((await drawn(page)).map(([, title]) => title).sort(), "the sessions the summary names after ten idle minutes").toEqual(titles);
    expect(await glanceOf(page).boundingBox(), "where the summary stands").toEqual(at);
    await asServed("after the ten minutes");
    expect(await stands(page)).toEqual(phone ? [1, 0] : [0, 1]);
    await expect(clear).toContainText(line);
    await expect(page.getByTestId("row"), "a clear list has no row").toHaveCount(0);
    // No input: the summary follows the fleet as before.
    setFleet([IDLE, "status=running", "substate=running"]);
    await expect.poll(async () => (await lineOf(page, IDLE))?.[0], { message: IDLE + "'s line, once it runs a turn", timeout: LISTED_WAIT_MS }).toBe("green");
    await asServed("once dev-idle runs a turn");
    expect(await stands(page)).toEqual(phone ? [1, 0] : [0, 1]);
    await expect(clear).toContainText(line);
    expect(await page.evaluate(() => Reflect.get(window, "__glanceAway") === true), "whether the summary was ever away, to the end").toBe(false);
    takeLines(guard, UNAUTHORIZED_LINE);
  } finally {
    restoreFleet();
  }
});

// A session's goal decides its line where it says so (John, 2026-12-04: "I can see very clearly that tron-dsv41f is
// blocked (the pi-goal-x status reports it as such). Why is it showing up with a green icon and Working?"). No
// session of the fixture fleet has a goal, and hera serves `goal: null` for each, so the field is stood in on the
// answer of the page's own read of the fleet, in the wire's form, `goal: { state, since }` (C3.7), on sessions hera
// serves as they are: one that
// works and whose goal reads blocked is red and says Blocked; one at rest whose goal is paused, and one that works
// whose goal is out of its budget, are yellow and say Paused and Budget limited; one in error whose goal is paused
// stays red and says Error; and a goal that is active, and one in a state this build does not know, leave the
// line as its status has it. Since CC-153: one that works whose goal is active with a wait scheduled is yellow and
// says Waiting, one in error whose goal waits so stays red and says Error, and one whose goal has failed is red and
// says Failed. Every line stands in the summary's order by those colours, and the head counts them.
test("aSessionsGoalThatReadsBlockedTurnsItsLineRedAndOneThatIsPausedYellow", async ({ fresh }, info) => {
  test.setTimeout(GLANCE_TEST_MS);
  const goals: Record<string, string> = { "dev-running": "blocked", [IDLE]: "paused", "dev-workflow": "budget_limited", "dev-auth": "paused", "dev-hooklag": "active", "dev-doorbell": "something-new",
    "dev-remote-workflow": "active", "dev-exited": "active", "dev-limited": "failed" };
  // The two whose active goal has a wait scheduled, until two hours on.
  const waits: readonly string[] = ["dev-remote-workflow", "dev-exited"];
  const wait = { until: new Date(Date.now() + 2 * 3_600_000).toISOString(), next_check: null };
  const mine = "Keep the fixture glance of " + info.project.name + " by its goals at " + String(Date.now());
  await ownList(fresh, mine);
  const { page } = await pairIn(fresh, uniqueName("glance"));
  noteFleet(page);
  const endFleet = await alter(page, "**/v1/fleet*", (json) => {
    const fleet = objectOf(json);
    return { ...fleet, sessions: (Array.isArray(fleet["sessions"]) ? fleet["sessions"] as unknown[] : []).map((one) => {
      const title = String(objectOf(one)["title"]), state = goals[title];
      return state === undefined ? one : { ...objectOf(one), goal: { state, since: "2026-12-04T19:27:00.000Z", wait: waits.includes(title) ? wait : null } };
    }) };
  });
  try {
    restoreFleet();
    await openStream(page);
    await expect(page.getByTestId("stream-clear")).toBeVisible({ timeout: ROW_WAIT_MS });
    await expect(glanceOf(page)).toBeVisible({ timeout: LIVE_WAIT_MS });
    // Each line's colour and the word it shows, by its session's title.
    const said = (): Promise<Record<string, [string | null, string]>> => page.locator('[data-testid="fleet-glance-line"]').evaluateAll((lines) => Object.fromEntries(lines.map((line) => [
      line.querySelector(".glance-title")?.textContent ?? "", [line.getAttribute("data-colour"), line.querySelector(".glance-word")?.lastChild?.textContent ?? ""]])));
    const wanted = { "dev-running": ["red", "Blocked"], [IDLE]: ["yellow", "Paused"], "dev-workflow": ["yellow", "Budget limited"], "dev-auth": ["red", "Error"],
      "dev-hooklag": ["green", "Working"], "dev-doorbell": ["grey", "Idle"], "dev-remote-workflow": ["yellow", "Waiting"], "dev-exited": ["red", "Error"], "dev-limited": ["red", "Failed"] };
    await expect.poll(async () => {
      const lines = await said();
      return Object.fromEntries(Object.keys(wanted).map((title) => [title, lines[title] ?? null]));
    }, { message: "the lines of the sessions whose goals were served", timeout: LISTED_WAIT_MS }).toEqual(wanted);
    // The page was served those goals, and every line stands by them, in the summary's order; the head counts the lines by colour.
    const served = (await lastFleet(page)).sessions;
    expect(served.filter((one) => one.goal !== null).map((one) => [one.title, one.goal]).sort(), "the goals hera's answer carried to the page").toEqual(Object.entries(goals).sort());
    await expect.poll(async () => drawn(page)).toEqual(expected((await lastFleet(page)).sessions));
    const lines = await drawn(page), count = (colour: string): number => lines.filter(([own]) => own === colour).length;
    await expect(page.getByTestId("fleet-glance-head")).toHaveText([[count("red"), "blocked"], [count("yellow"), "waiting"], [count("green"), "working"], [count("grey"), "at rest"]]
      .filter(([n]) => n !== 0).map(([n, word]) => String(n) + " " + String(word)).join(" \u00B7 "));
    expect(lines.slice(0, count("red")).map(([, title]) => title), "the blocked stand first, by title").toContain("dev-running");
  } finally {
    await endFleet();
  }
});

// Drawn once in every layout, and moved without a second copy when the window turns from one layout to another:
// three columns, two, one, two again and three. In each the summary stands where that layout has it, the detail's
// pane beside a list and the list in one column, with the lines hera served; and a watch of the page, set before
// the first turn, never saw two summaries in the document at once, between two turns or at one.
test("turningTheWindowBetweenLayoutsMovesTheSummaryAndNeverDrawsItTwice", async ({ fresh }, info) => {
  test.setTimeout(GLANCE_TEST_MS);
  const page = await atTheSummary(fresh, "Keep the fixture glance of " + info.project.name + " once at " + String(Date.now()));
  await page.evaluate(() => {
    const seen = { most: document.querySelectorAll('[data-testid="fleet-glance"]').length };
    Reflect.set(window, "__glancesSeen", seen);
    new MutationObserver(() => {
      seen.most = Math.max(seen.most, document.querySelectorAll('[data-testid="fleet-glance"]').length);
    }).observe(document.body, { subtree: true, childList: true });
  });
  for (const [width, layout] of [[1440, "three"], [900, "two"], [390, "one"], [760, "two"], [1440, "three"], [390, "one"]] as const) {
    await page.setViewportSize({ width, height: 844 });
    await expect(page.getByTestId("app"), String(width)).toHaveAttribute("data-layout", layout);
    await expect.poll(() => stands(page), { message: "where the summary stands at " + String(width) + " px, " + layout + " columns" }).toEqual(layout === "one" ? [1, 0] : [0, 1]);
    await expect(glanceOf(page)).toHaveCount(1);
    await expect.poll(async () => drawn(page), "its lines at " + String(width) + " px").toEqual(expected((await lastFleet(page)).sessions));
  }
  expect(await page.evaluate(() => (Reflect.get(window, "__glancesSeen") as { most: number }).most), "the most summaries the document ever held at once").toBe(1);
});

// What the summary asks of hera while it stands, with no Fleet open: her snapshot of the fleet when it comes and
// then at the model's own pace, every 30 s and at a frame that names another revision, and never a row's lines,
// which are the Fleet's own list's (`GET /v1/sessions?ids=`). Over 65 s of a summary that stands: the read at its
// coming and the two that fall due, and no more than a quiet fleet's frames add. And each coming reads once more:
// the Fleet opened and left again is one read for the Fleet and one for the summary's return.
test("theSummaryReadsTheSnapshotAtItsComingAndEvery30sAndAsksForNoRowsLines", async ({ fresh }, info) => {
  test.setTimeout(GLANCE_TEST_MS);
  const asked: string[] = [];
  fresh.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (request.method() === "GET" && (path === "/v1/fleet" || path.startsWith("/v1/sessions"))) asked.push(path);
  });
  const page = await atTheSummary(fresh, "Keep the fixture glance of " + info.project.name + " paced at " + String(Date.now()));
  const reads = (): number => asked.filter((path) => path === "/v1/fleet").length;
  await expect.poll(reads, "the read at its coming").toBeGreaterThanOrEqual(1);
  const first = reads();
  info.annotations.push({ type: "measured", description: "reads of the snapshot at the summary's coming: " + String(first) });
  expect(first, "reads at its coming: its own, and one more where a frame named a revision before the first was held").toBeLessThanOrEqual(2);
  await page.waitForTimeout(65_000);
  const stood = reads() - first;
  info.annotations.push({ type: "measured", description: "reads of the snapshot in 65 s of a summary that stands, after the one at its coming: " + String(stood) });
  expect(stood >= 2 && stood <= 6, "reads of the snapshot in 65 s of a summary that stands: " + String(stood)).toBe(true);
  expect(asked.filter((path) => path.startsWith("/v1/sessions")), "no row's lines and no session's detail are asked for").toEqual([]);
  await expect.poll(async () => drawn(page)).toEqual(expected((await lastFleet(page)).sessions));
});
