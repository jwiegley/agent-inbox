// The dashboard's run (app/README.md, "Phase 2B's dashboard run"), its rows
// 8, 10 to 12 and 15, against the fixture fleet, in both engines: three taps
// from the stream to a session's chat; a session's detail, with its word and
// reason as hera served them, its open item answered in place and undone, its
// last response, its pane, and what it does; the steward's detail, with its
// DIGEST.md read, its Digest, pressed by a double click, sent once, held and
// undone, and its question answered in place and undone; the paused steward;
// and an item's header, which opens its session's detail or its steward's,
// from which the title of that item's panel is the way back to it. Each test
// is named for its row. And, in one column, a double click on a low row of
// the Fleet's list, whose second click falls where the detail's foot stands:
// it opens the detail and no chat, read under the page's stopped clock; and
// no line that comes and goes over a detail moves its panels' options or a
// steward's Digest (W7's Task 17). And a detail's wait itself, under the
// stopped clock (W7's Task 34): a panel's option and a steward's Digest take
// no tap for the settle time after the panels were drawn, nor an option
// after a Digest's answer.
// And, in the desktop projects, the Fleet's entry of the navigation pressed
// on a session's detail, a steward's, a topic and a pane: each returns to
// the Fleet's list by a new entry, from which one Back is that screen again
// (W7's Task 19; the keys' case of the same name is keys.spec.ts's).
// Rows 1 to 4, 9, 13, 14 and 17 are
// fleet.spec.ts's, and the decision John gave the steward is read at the end
// of zz-steward.spec.ts, behind the one test that gives it.
//
// The run has one fleet, which the four projects use one after another. Rows
// 10 and 11 each pair a device of their own, under a hold of 5 s: hera paces
// a device's typed operations, an undone one counted too, and its reads of a
// detail and of a pane, and this file is the first of the dashboard's in a
// project, straight after files that answered on the worker's device. Four
// typed operations a project are made here, each undone inside its hold, so
// that nothing reaches a pane: row 10's answer to dev-menu's menu, row 11's
// Digest and its letter, and the one Digest of the detail's wait, on a
// device of that case's own. Each is held to exactly one POST of the page's
// (sentOnce): a write sent twice is this file's named failure. The steward's
// question, dev-1, which the fleet asks once, is open whenever this file
// runs: the one test that lets an answer to it go is the last of
// zz-steward.spec.ts, in the last project. What stays standing is dev-menu's
// open menu, the chat of dev-prose, which row 8 opens and writes nothing
// into, and dev-permission's dialog, which row 15 opens and leaves open.
import type { Locator, Page } from "@playwright/test";
import { ROWS_PACE_MS } from "../src/core/side/visible";
import { expect, LIVE_WAIT_MS, takeLines, test } from "./fixtures";
import { ownDevice } from "./support/chat";
import { readEnv } from "./support/env";
import { MENU_OPEN, openForm, paneHolds, typedIn } from "./support/fleet";
import { conductorRow, lastFleet, openFleet, openSession, sessionRow, topicRow } from "./support/fleetPage";
import {
  ACT_WAIT_MS, dump, FRAMES_MS, HOLD_S, itemWrites, letPass, member, middleOf, openByLink, openItem, openStream, question, ROW_WAIT_MS, SETTLE_MS, stopClock, watch, WRITE_ID,
  WRITE_WAIT_MS,
} from "./support/page";
import type { Watched } from "./support/page";
import { movedSince, noticeInTheBand, outsideTheWindow, refuse, standsAtRest, whatStands } from "./support/parity";

// The nine words of C3.8, each by the status hera serves: the test's own table, which no file of the client is read for.
const WORDS: Readonly<Record<string, string>> = {
  unreachable: "Unreachable", needs_you: "Needs you", error: "Error", limited: "Limited", paused: "Paused", stale: "Stale", working: "Working",
  idle: "Idle", stopped: "Stopped",
};
// The fixture sessions these rows read, each by its title; the steward, by its conductor's name; and the pane of its session.
const MENU = "dev-menu", PROSE = "dev-prose", PERMISSION = "dev-permission", WORKFLOW = "dev-workflow", DOORBELL = "dev-doorbell";
const STEWARD = "dev-steward", QUIET_STEWARD = "dev-quiet-steward", STEWARD_PANE = "conductor-dev-steward";
// A topic of the fleet, by its channel.
const TOPIC = "dev-fleet";
// The steward's question, which the fleet asks once.
const STEWARD_QUESTION = "stq:dev-steward:dev-1";
// A session's id, as hera names one (C0.5), and the item's route, under a tag.
const SESSION_ID = /^[0-9a-f]{8}-\d+$/;
const ITEM_URL = /\/item\/[0-9a-f]{16}$/;
// How long after an Undo a pane is read again: longer than the hold that was undone.
const AFTER_UNDO_MS = 8_000;
// A test that pairs a device of its own, waits for the fleet's questions, and waits out a hold it undid.
const OWN_DEVICE_MS = 240_000;
// Within how long of a detail's opening its foot's Chat takes a press, by the page's clock: the detail's wait (SETTLE_MS) and a drawing, a second in all.
const FOOT_WITHIN_MS = 1_000;
// How long a test looks for a request that must not have gone.
const NOTHING_SENT_MS = 2_000;
// How much of a row's control must stand where the foot's Chat will, each way, in CSS pixels, for a click there to be on both.
const SHARED_LEAST_PX = 12;
// How far the list is moved between two looks for a row that stands where the foot's Chat will, in CSS pixels, and how often.
const NUDGE_PX = 24, NUDGES_MOST = 80;
// How long past the pace of the rows' read a list that was moved is given for its rows' lines to come, and how often a row is sought.
const LINES_ROOM_MS = 1_500, TRIES_MOST = 3;
// hera's refusal of a chat it cannot open, by its code and its line (C11), and the browser's own line in the console for that status
// as a test's route answers with it, whose words for 422 are Playwright's and not hera's server's.
const CHAT_REFUSED = { status: 422, code: "chat_unavailable", line: "Chat with this session at its terminal for now." };
const UNPROCESSABLE_LINE = "Failed to load resource: the server responded with a status of 422 (Unprocessable Entity)";
// How long the page's passing notice has to go: it stands for 2 s, and the session takes it away at its next tick, a second apart.
const NOTICE_GONE_MS = 8_000;
// The controls of a detail that start a write: every option of its open items' panels, and a steward's Digest.
const WRITING = '[data-testid="detail-panel"] [data-testid="option"], [data-testid="steward-digest"]';
// A detail's scroller, by its class: it has no test id of its own.
const DETAIL_SCROLLER = ".side-scroll";

// What the entry in front holds.
function state(page: Page): Promise<unknown> {
  return page.evaluate((): unknown => history.state);
}

// The id that hera's answer to the context's `count`th write to a path that ends with `pathEnds` gives its hold, once that answer has come.
async function holdOf(seen: Watched, pathEnds: string, count: number): Promise<string> {
  await expect.poll(() => seen.responses("POST", pathEnds).length, { message: "hera took the write to " + pathEnds, timeout: WRITE_WAIT_MS }).toBeGreaterThanOrEqual(count);
  const answer = seen.responses("POST", pathEnds)[count - 1];
  expect(answer?.status, "hera holds the write to " + pathEnds).toBe(202);
  return String(member(answer?.json, "hold_id"));
}

// hera's word that the hold `hold` was cancelled, awaited: what it answered the page's Undo of it.
async function cancelled(seen: Watched, hold: string): Promise<void> {
  await expect.poll(() => seen.responses("DELETE", "/v1/holds/" + hold), { message: "hera cancelled the hold " + hold, timeout: WRITE_WAIT_MS })
    .toEqual([{ status: 200, json: expect.objectContaining({ state: "cancelled" }) }]);
}

// The page made exactly one POST to a path that ends with `pathEnds`: the write a test tapped once was sent once.
// It is read once hera has answered that write's Undo, and again at the test's end, past the hold's time.
function sentOnce(seen: Watched, pathEnds: string): void {
  expect(seen.bodies("POST", pathEnds), "the POSTs the page made to " + pathEnds).toHaveLength(1);
}

// In the page: a point at which a session's row of the Fleet's list takes a
// click now and the box `chat` stands, with that row's session; null where
// no row's control shares enough of the box. With `move` the list's scroller
// is moved a little at each look that finds none, from its top down, so that
// a row comes to stand there; without it the list is looked at as it stands.
// `least` is how much of the control must lie in the box each way, `nudge`
// the move and `most` how many looks are made.
function aRowUnder(p: { chat: { x: number; y: number; width: number; height: number }; least: number; nudge: number; most: number; move: boolean }): { x: number; y: number; session: string } | null {
  const list = document.querySelector('[data-testid="fleet"]'), scroller = list === null ? null : list.closest(".scroll");
  if (list === null || scroller === null) return null;
  const look = (): { x: number; y: number; session: string } | null => {
    for (const row of list.querySelectorAll('tr[data-testid="session-row"]')) {
      const control = row.querySelector('[data-testid="row-open"]'), session = row.getAttribute("data-session");
      if (control === null || session === null) continue;
      const at = control.getBoundingClientRect();
      const left = Math.max(at.left, p.chat.x), right = Math.min(at.right, p.chat.x + p.chat.width);
      const top = Math.max(at.top, p.chat.y), bottom = Math.min(at.bottom, p.chat.y + p.chat.height);
      if (right - left < p.least || bottom - top < p.least) continue;
      const x = (left + right) / 2, y = (top + bottom) / 2;
      if (document.elementFromPoint(x, y)?.closest('[data-testid="row-open"]') === control) return { x, y, session };
    }
    return null;
  };
  if (!p.move) return look();
  scroller.scrollTop = 0;
  for (let looks = 0; looks < p.most; looks += 1) {
    const found = look();
    if (found !== null) return found;
    const before = scroller.scrollTop;
    scroller.scrollTop = before + p.nudge;
    if (scroller.scrollTop === before) return null;
  }
  return null;
}

// The panel of the item `id` among a detail's open items: by the item, never by how many panels the detail holds.
function panelOf(detail: Locator, id: string): Locator {
  return detail.locator('[data-testid="detail-panel"][data-item="' + id + '"]');
}

// The option of the key `key` on a panel.
function optionOf(panel: Locator, key: string): Locator {
  return panel.locator('[data-testid="option"][data-key="' + key + '"]');
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("row8ThreeTapsReachASessionsChat", async ({ page, profile }) => {
  const seen = watch(profile.context);
  await openStream(page);
  // From the stream: the Fleet, the session's row, and Chat on its detail.
  await page.getByTestId("nav-fleet").click();
  const row = sessionRow(page, PROSE);
  await expect(row).toBeVisible({ timeout: LIVE_WAIT_MS });
  const id = (await row.getAttribute("data-session")) ?? "";
  await row.getByTestId("row-open").click();
  await page.getByTestId("detail-chat").click();

  // hera was asked once for that session's chat, and the chat's own screen shows it: an item of its own.
  await expect(page.getByTestId("chat")).toHaveAttribute("data-item", "chat:" + id, { timeout: WRITE_WAIT_MS });
  expect(id).toMatch(SESSION_ID);
  // The opening names its own write (C3.1; W7's Task 50), under which hera records it.
  expect(seen.bodies("POST", "/v1/chats")).toEqual([{ session: id, write_id: expect.stringMatching(WRITE_ID) }]);
  await expect(page).toHaveURL(ITEM_URL);
  expect(await state(page)).toEqual({ v: 1, item_id: "chat:" + id });
});

test("row10ASessionsDetail", async ({ fresh }) => {
  test.setTimeout(OWN_DEVICE_MS);
  openForm(MENU);
  const { page, seen } = await ownDevice(fresh, HOLD_S);
  const asked = question(page, MENU);
  await expect(asked).toBeVisible({ timeout: ROW_WAIT_MS });
  const item = (await asked.getAttribute("data-item")) ?? "";
  await openFleet(page);
  const id = await openSession(page, MENU);
  const detail = page.getByTestId("session-detail"), line = page.getByTestId("strip-line"), undo = page.getByTestId("strip-undo");

  // Its word and its reason are what hera served for it: the status, the word of that status, and the reason as it stands.
  await expect(async () => {
    const served = (await lastFleet(page)).sessions.find((one) => one.id === id);
    expect(served, "the snapshot lists the session").toBeDefined();
    expect(await detail.getByTestId("detail-head").getAttribute("data-status")).toBe(served?.status);
    expect(await detail.getByTestId("detail-word").allTextContents()).toEqual([WORDS[served?.status ?? ""]]);
    expect(await detail.getByTestId("detail-reason").textContent()).toBe(served?.reason.text);
  }, "the detail reads what hera served for its session").toPass({ timeout: ACT_WAIT_MS });

  // Under Open items, the panel of its menu, with the menu's options; and its last response, as Markdown.
  const panel = panelOf(detail, item);
  await expect(detail.getByTestId("detail-open-items").locator("h2")).toHaveText("Open items", { timeout: LIVE_WAIT_MS });
  for (const key of ["1", "2"]) await expect(optionOf(panel, key)).toBeVisible({ timeout: ACT_WAIT_MS });
  await expect(detail.getByTestId("last-response-heading")).toHaveText(/^Last response \d\d:\d\d$/, { timeout: ACT_WAIT_MS });
  await expect(detail.getByTestId("last-response")).toHaveAttribute("data-format", "markdown");

  // Option 2, tapped in the panel, is held; Undo inside the hold brings the options back, and nothing reaches the pane.
  const typed = typedIn(MENU);
  await optionOf(panel, "2").click();
  await expect(line).toHaveText("Answered Permissive \u00B7 dev-menu");
  await expect(undo).toBeVisible();
  const hold = await holdOf(seen, "/answer", 1);
  await undo.click();
  await cancelled(seen, hold);
  // The one tap was one answer, and stays one past the hold's time.
  sentOnce(seen, "/answer");
  for (const key of ["1", "2"]) await expect(optionOf(panel, key)).toBeEnabled({ timeout: WRITE_WAIT_MS });
  await page.waitForTimeout(AFTER_UNDO_MS);
  await paneHolds(MENU, MENU_OPEN);
  expect(typedIn(MENU), "nothing was typed into dev-menu's pane").toEqual(typed);
  sentOnce(seen, "/answer");

  // Its pane, read by this one view: the text as the session's pane has it, the time hera captured it, and no field anywhere.
  const pane = page.getByTestId("pane");
  await detail.getByTestId("detail-pane").click();
  await expect(pane).toHaveAttribute("data-session", id);
  await expect(pane).toHaveAttribute("data-turn", "reading");
  await expect(pane.getByTestId("pane-text")).toContainText(MENU_OPEN, { timeout: ACT_WAIT_MS });
  await expect(pane.getByTestId("pane-as-of")).toHaveText(/^as of \d\d:\d\d:\d\d$/);
  await expect(pane.locator("input, textarea, select, [contenteditable]")).toHaveCount(0);
  // The pane is left by its own way back, so that no read of it runs on.
  await page.getByTestId("pane-back").click();
  await expect(pane).toHaveCount(0);
  await expect(detail).toHaveAttribute("data-session", id);
  await page.getByTestId("detail-back").click();
  await expect(detail).toHaveCount(0);

  // A session at work says what it does on its detail.
  await openSession(page, WORKFLOW);
  await expect(detail.getByTestId("detail-doing")).toHaveText("workflow: ledger-check \u00B7 3/5 \u00B7 6m12s", { timeout: ACT_WAIT_MS });
  await page.getByTestId("detail-back").click();
  await expect(detail).toHaveCount(0);

  // A session at its prompt beside a background shell: its row shows what it said, and its detail what runs.
  const shell = sessionRow(page, DOORBELL);
  await shell.scrollIntoViewIfNeeded();
  await expect(shell.getByTestId("session-last")).toHaveText(/^said /, { timeout: LIVE_WAIT_MS });
  await openSession(page, DOORBELL);
  await expect(detail.getByTestId("detail-doing")).toHaveText("background shell", { timeout: ACT_WAIT_MS });
});

// The steward's question is open: the fleet asks it once, and only zz-steward.spec.ts lets an answer go. The Inbox
// lists no row of it (J125 and J131, John's word: "Just omit all conductor and steward messages altogether"), so it
// is read where the page keeps it, in its own store, which holds every item hera has given it, a row or not.
async function stewardsQuestionIsOpen(page: Page): Promise<void> {
  const stateIn = (value: unknown): string | null => {
    if (typeof value !== "object" || value === null) return null;
    if (!Array.isArray(value) && member(value, "id") === STEWARD_QUESTION && typeof member(value, "state") === "string") return String(member(value, "state"));
    for (const inner of Object.values(value)) {
      const found = stateIn(inner);
      if (found !== null) return found;
    }
    return null;
  };
  await expect.poll(async () => stateIn(JSON.parse(await dump(page))), { message: "the state of the steward's question, as the page keeps it", timeout: ROW_WAIT_MS }).toBe("open");
}

test("row11TheStewardsDetail", async ({ fresh }) => {
  test.setTimeout(OWN_DEVICE_MS);
  const { page, seen } = await ownDevice(fresh, HOLD_S);
  await stewardsQuestionIsOpen(page);
  await openFleet(page);
  await conductorRow(page, STEWARD).getByTestId("row-open").click();
  const detail = page.getByTestId("steward-detail"), line = page.getByTestId("strip-line"), undo = page.getByTestId("strip-undo");
  await expect(detail).toHaveAttribute("data-steward", STEWARD);

  // Its topic and STATUS's line, its purpose, its members and its decisions.
  const status = detail.getByTestId("steward-status");
  await expect(status).toContainText("+dev-fleet");
  await expect(status).toHaveText(/tick 15 \u00B7 open \d+ \u00B7 active \d+ \u00B7 last post /);
  await expect(detail.getByTestId("steward-purpose")).not.toBeEmpty();
  await expect(detail.getByTestId("steward-member").filter({ hasText: /^dev-worker \u00B7 hera \u00B7 claude$/ })).toHaveCount(1, { timeout: LIVE_WAIT_MS });
  const decisions = detail.getByTestId("steward-decision-line");
  await expect(decisions.first()).toBeVisible();
  for (const decision of await decisions.allTextContents()) expect(decision).toMatch(/^D-\d+ \d\d:\d\dZ \u00B7 /);

  // Read DIGEST.md shows the file.
  await detail.getByTestId("steward-read-digest").click();
  await expect(detail.getByTestId("steward-digest-text")).not.toBeEmpty({ timeout: WRITE_WAIT_MS });

  // Digest, pressed by a double click, is sent once and held: its button takes nothing while the strip offers the
  // Undo, and that one Undo, inside the hold, cancels the one hold there is.
  const typed = typedIn(STEWARD_PANE), press = detail.getByTestId("steward-digest");
  await press.dblclick();
  await expect(line).toHaveText("Digest \u00B7 dev-steward");
  await expect(undo).toBeVisible();
  const digest = await holdOf(seen, "/digest", 1);
  await expect(press, "Digest while its hold waits").toBeDisabled();
  await expect(undo).toBeVisible();
  await undo.click();
  await cancelled(seen, digest);
  sentOnce(seen, "/digest");

  // Its open question's panel shows the letters; one tapped is held, and Undo inside the hold brings the letters back.
  const panel = panelOf(detail, STEWARD_QUESTION);
  for (const key of ["A", "B"]) await expect(optionOf(panel, key)).toBeVisible({ timeout: ACT_WAIT_MS });
  await optionOf(panel, "A").click();
  await expect(line).toHaveText(/^Answered /);
  await expect(undo).toBeVisible();
  const answer = await holdOf(seen, "/answer", 1);
  await undo.click();
  await cancelled(seen, answer);
  sentOnce(seen, "/answer");
  for (const key of ["A", "B"]) await expect(optionOf(panel, key)).toBeEnabled({ timeout: WRITE_WAIT_MS });

  // Nothing of the undone Digest or of the undone letter reaches the steward's pane, and each was sent once: the
  // double click's second click, and no later press, made no POST of its own.
  await page.waitForTimeout(AFTER_UNDO_MS);
  expect(typedIn(STEWARD_PANE), "nothing was typed into the steward's pane").toEqual(typed);
  sentOnce(seen, "/digest");
  sentOnce(seen, "/answer");
});

test("row12ThePausedSteward", async ({ page }) => {
  await openFleet(page);
  const row = conductorRow(page, QUIET_STEWARD);
  await expect(row.getByTestId("conductor-word")).toHaveText("Paused");
  await expect(row.getByTestId("conductor-line")).toHaveText(/^(tick 15 \u00B7 open 0 \u00B7 active 0 \u00B7 last post .+|no STATUS)/);

  // It keeps no DIGEST.md, and its detail says so.
  await row.getByTestId("row-open").click();
  const detail = page.getByTestId("steward-detail");
  await expect(detail).toHaveAttribute("data-steward", QUIET_STEWARD);
  await detail.getByTestId("steward-read-digest").click();
  await expect(detail.getByTestId("steward-digest-none")).toHaveText("No DIGEST.md", { timeout: WRITE_WAIT_MS });
});

test("row15AnItemsHeaderOpensItsSessionOrItsSteward", async ({ page }) => {
  openForm(PERMISSION);
  await openStream(page);
  const item = page.getByTestId("item"), detail = page.getByTestId("session-detail"), steward = page.getByTestId("steward-detail");

  // A session's question: the asker's title in its header opens that session's detail, and the way back returns to the item.
  const id = await openItem(page, PERMISSION);
  await page.getByTestId("item-asker").click();
  await expect(detail).toBeVisible();
  await expect(page.getByTestId("detail-title")).toHaveText(PERMISSION, { timeout: LIVE_WAIT_MS });
  const session = (await detail.getAttribute("data-session")) ?? "";
  expect(session).toMatch(SESSION_ID);
  expect(await state(page)).toEqual({ v: 1, session_id: session, view: "session" });
  await page.getByTestId("detail-back").click();
  await expect(detail).toHaveCount(0);
  await expect(item).toHaveAttribute("data-item", id);

  // From that detail again, which lists the item it stands over: the title of that item's panel is the way back
  // to it. The detail goes, the item's screen shows its item, and the path and the entry are the item's own, as
  // they were before the detail was pushed: nothing was pushed over it.
  const path = new URL(page.url()).pathname, under = await state(page);
  expect(path).toMatch(ITEM_URL);
  await page.getByTestId("item-asker").click();
  await expect(detail).toHaveAttribute("data-session", session);
  const title = panelOf(detail, id).getByTestId("detail-panel-open");
  await expect(title).toBeVisible({ timeout: LIVE_WAIT_MS });
  await title.click();
  await expect(detail).toHaveCount(0);
  await expect(item).toHaveAttribute("data-item", id);
  expect(new URL(page.url()).pathname).toBe(path);
  expect(await state(page)).toEqual(under);

  // The steward's question, while it is open: its header opens its steward's detail. The Inbox lists no row of it
  // (J125, J131): its page is opened by the link to its tag, as a notification's link opens it.
  await openByLink(page, STEWARD_QUESTION);
  await expect(item).toHaveAttribute("data-item", STEWARD_QUESTION);
  await page.getByTestId("item-asker").click();
  await expect(steward).toHaveAttribute("data-steward", STEWARD);
  expect(await state(page)).toEqual({ v: 1, steward: STEWARD });
  await page.getByTestId("detail-back").click();
  await expect(steward).toHaveCount(0);
  await expect(item).toHaveAttribute("data-item", STEWARD_QUESTION);
});

// W7's Task 19 (W4's parked item): the Fleet's entry of the navigation did
// nothing while a detail or a pane stood on `/fleet`. It goes to the Fleet's
// own list now, as a press from another root does: a new entry at the
// Fleet's path whose state holds nothing, so that no side screen stands, and
// the browser's Back returns to the screen it was pressed on. The pane is
// the last, and is left by its own way back, so that no read of it runs on.
// It types nothing and writes nothing: four reads of a detail and the reads
// of one pane.
test("theFleetsEntryReturnsToTheListFromADetailAndAPane", async ({ page }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects, as the keys' case of the same name: a list beside its detail, and the navigation beside both");
  await openFleet(page);
  const entry = page.getByTestId("nav-fleet"), list = page.getByTestId("fleet");
  const session = page.getByTestId("session-detail"), steward = page.getByTestId("steward-detail"), topic = page.getByTestId("topic-screen"), pane = page.getByTestId("pane");
  const sides = [session, steward, topic, pane];

  // The Fleet's entry pressed while `screen` stands, whose entry holds `held`: the list alone, in a new entry; and one Back is that screen again.
  const returns = async (screen: Locator, held: unknown, what: string): Promise<void> => {
    await expect(screen, what).toBeVisible();
    expect(await state(page), what + ": the entry that names it").toEqual(held);
    await entry.click();
    for (const side of sides) await expect(side, "the Fleet's entry pressed on " + what).toHaveCount(0);
    await expect(list, "the Fleet's entry pressed on " + what).toBeVisible();
    await expect(page.getByTestId("app")).toHaveAttribute("data-route", "fleet");
    expect([new URL(page.url()).pathname, await state(page)], "the entry the press wrote, from " + what).toEqual(["/fleet", { v: 1 }]);
    // A second press there writes nothing: the list is in front already, and one Back is still the screen.
    await entry.click();
    await page.goBack();
    await expect(screen, "one Back after the Fleet's entry, from " + what).toBeVisible();
    expect([new URL(page.url()).pathname, await state(page)], "the entry Back returned to, " + what).toEqual(["/fleet", held]);
  };

  // A session's detail.
  const id = await openSession(page, PROSE);
  await returns(session, { v: 1, session_id: id, view: "session" }, "a session's detail");
  await expect(session).toHaveAttribute("data-session", id);
  await page.getByTestId("detail-back").click();
  await expect(session).toHaveCount(0);

  // A steward's detail.
  await conductorRow(page, QUIET_STEWARD).getByTestId("row-open").click();
  await returns(steward, { v: 1, steward: QUIET_STEWARD }, "a steward's detail");
  await expect(steward).toHaveAttribute("data-steward", QUIET_STEWARD);
  await page.getByTestId("detail-back").click();
  await expect(steward).toHaveCount(0);

  // A topic.
  await topicRow(page, TOPIC).getByTestId("row-open").click();
  await returns(topic, { v: 1, topic: TOPIC }, "a topic");
  await expect(topic).toHaveAttribute("data-topic", TOPIC);
  await page.getByTestId("detail-back").click();
  await expect(topic).toHaveCount(0);

  // A session's pane, pushed over its detail: the entry returns to the list past both, and Back is the pane again.
  expect(await openSession(page, PROSE)).toBe(id);
  await session.getByTestId("detail-pane").click();
  await expect(pane).toHaveAttribute("data-session", id);
  await returns(pane, { v: 1, session_id: id, view: "pane" }, "a session's pane");
  await expect(pane).toHaveAttribute("data-session", id);
  await page.getByTestId("pane-back").click();
  await expect(pane).toHaveCount(0);
  await expect(session).toHaveAttribute("data-session", id);
  await page.getByTestId("detail-back").click();
  await expect(session).toHaveCount(0);
  await expect(list).toBeVisible();
});

// In one column a detail's foot stands where the Fleet's low rows stood a frame before, and the detail's controls
// wait from its first drawing (`mayOpen` of src/core/side/panels.ts). The wait is the page's clock's, so the case
// holds that clock (W7's Task 34, which took the foot's second off wall time): it stands from before the double
// click, the foot's Chat is drawn waiting for as long as it stands, and takes a press once a second of it was let
// pass. On a device of the test's own, whose clock is the test's.
test("aDoubleClickOnALowRowOpensItsDetailAndNoChat", async ({ fresh }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: one column, where a detail's foot stands where the list's low rows stood");
  test.setTimeout(OWN_DEVICE_MS);
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  const { page, seen } = await ownDevice(fresh, 0);
  await openFleet(page);
  const detail = page.getByTestId("session-detail"), chat = page.getByTestId("detail-chat");

  // Where the foot's Chat stands on a session's detail, read off one that is opened and left.
  await openSession(page, PROSE);
  await expect(chat).toBeEnabled({ timeout: LIVE_WAIT_MS });
  const foot = await chat.boundingBox();
  if (foot === null) throw new Error("the detail's foot draws no Chat");
  await page.getByTestId("detail-back").click();
  await expect(detail).toHaveCount(0);
  await expect(page.getByTestId("session-row").first()).toBeVisible();

  // A session's row brought to stand there, and a double click at a point that is on the row's control now and
  // on Chat once the detail is drawn: its first click opens the row. The rows that the move brought on screen
  // are asked for their last lines, and a row that grows as its line comes moves the rows under it: so the list
  // is given the time of that read, and the point is found again on the list as it then stands, with no move.
  const sought = { chat: foot, least: SHARED_LEAST_PX, nudge: NUDGE_PX, most: NUDGES_MOST };
  let low: { x: number; y: number; session: string } | null = null;
  for (let tries = 0; tries < TRIES_MOST && low === null; tries += 1) {
    await page.evaluate(aRowUnder, { ...sought, move: true });
    await page.waitForTimeout(ROWS_PACE_MS + LINES_ROOM_MS);
    low = await page.evaluate(aRowUnder, { ...sought, move: false });
  }
  if (low === null) throw new Error("no session's row of the Fleet's list can stand where the detail's foot draws Chat");
  expect(low.session).toMatch(SESSION_ID);
  const chats = seen.bodies("POST", "/v1/chats").length;
  // The page's clock stands from here on: the detail's wait begins with its drawing, and none of it passes unasked.
  await stopClock(page);
  await page.mouse.dblclick(low.x, low.y);
  await letPass(page, FRAMES_MS);
  await expect(detail).toHaveAttribute("data-session", low.session);
  // The point is on the foot's Chat, which is what the second click met.
  const met = await chat.boundingBox();
  expect(met !== null && low.x > met.x && low.x < met.x + met.width && low.y > met.y && low.y < met.y + met.height, "the double click's point lies on the foot's Chat").toBe(true);

  // Chat waits, and is drawn so, while the clock stands inside the detail's wait; and takes a press once a second of the page's clock has passed.
  await expect(chat).toBeDisabled();
  await expect(chat).toHaveAttribute("aria-busy", "true");
  await letPass(page, FOOT_WITHIN_MS);
  await expect(chat).toBeEnabled();
  // The second click opened no chat: hera was asked for none, and the page stands on the detail, at the Fleet's path.
  await page.clock.resume();
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(seen.bodies("POST", "/v1/chats").length - chats, "the chats hera was asked for").toBe(0);
  await expect(page.getByTestId("chat")).toHaveCount(0);
  await expect(detail).toHaveAttribute("data-session", low.session);
  expect(new URL(page.url()).pathname).toBe("/fleet");
});

// Under 700 no line that comes and goes over a detail moves its panels (W7's Task 17; the fleet plan's ruling E15,
// which the undo strip's room already held to). The frame pins the freshness line, the notice and a failed
// pairing's line in the one pane, over the detail, and each took a row of the detail's grid there: the notice's
// coming took its height from the scroller, whose panels' options and a steward's Digest, each of which starts a
// write, then stood elsewhere under the finger. Task 17 laid the notice over the top of the scroller; since J95 it
// stands in the foot band, the screen's last row, whose room is there always. On dev-menu's detail and on the steward's, the foot's Chat is refused by the test in hera's own form: its
// line is the page's passing notice, which comes with the refusal and is gone 2 s on, and the options of the
// detail's panel, and on the steward's its Digest, are read before, while and after it stands.
test("noLineMovesADetailsPanels", async ({ page, profile, guard }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: one pane, in which the lines stand over the detail");
  openForm(MENU);
  const seen = watch(profile.context);
  await openStream(page);
  const asked = question(page, MENU);
  await expect(asked).toBeVisible({ timeout: ROW_WAIT_MS });
  const item = (await asked.getAttribute("data-item")) ?? "";
  await stewardsQuestionIsOpen(page);
  await page.getByTestId("nav-fleet").click();
  await expect(page.getByTestId("fleet-header"), "the Fleet's own line names hera's sessions").toContainText("hera ", { timeout: LIVE_WAIT_MS });
  const notice = page.getByTestId("stream-line"), chat = page.getByTestId("detail-chat");

  // The foot's Chat of the detail in front, refused: what stands before the press, under the notice and once it has gone.
  const refusedOver = async (names: readonly string[], about: string): Promise<void> => {
    await expect(chat).toBeEnabled();
    const before = await standsAtRest(page, WRITING, DETAIL_SCROLLER);
    expect(Object.keys(before.boxes), about + ": its controls that write, of " + JSON.stringify(before)).toEqual(expect.arrayContaining([...names]));
    expect(outsideTheWindow(before), about + ": the controls that reach outside the window").toEqual([]);
    expect([before.notice, before.noticeHeight], about + ": no notice stands yet").toEqual(["", 0]);
    await chat.click();
    await expect(notice, about).toHaveText(CHAT_REFUSED.line);
    const under = await whatStands(page, WRITING, DETAIL_SCROLLER);
    expect([under.notice, under.noticeHeight > 0], about + ": the notice stands, with its height, in the reading of the controls").toEqual([CHAT_REFUSED.line, true]);
    // It stands in the foot band, under the detail's scroller and its foot, and both the band and the scroller are where they stood (J95).
    expect(noticeInTheBand(before, under), about + ": the notice inside the band, and the band where it stood, of " + JSON.stringify([before, under])).toBe(true);
    expect(under.scrollerTop, about + ": the scroller's top under the notice").toBe(before.scrollerTop);
    expect(movedSince(before, under), about + ": the controls that moved as the notice came, from " + JSON.stringify(before)).toEqual([]);
    await expect(notice, about).toHaveText("", { timeout: NOTICE_GONE_MS });
    await expect(chat).toBeEnabled();
    expect(movedSince(before, await whatStands(page, WRITING)), about + ": the controls that moved as the notice went, from " + JSON.stringify(before)).toEqual([]);
  };

  const lift = await refuse(page, "POST", "/v1/chats", CHAT_REFUSED.status, CHAT_REFUSED.code, CHAT_REFUSED.line);
  try {
    // dev-menu's detail: the panel of its menu, with the menu's options, and its last response under them.
    await openSession(page, MENU);
    const session = page.getByTestId("session-detail");
    for (const key of ["1", "2"]) await expect(optionOf(panelOf(session, item), key)).toBeVisible({ timeout: ACT_WAIT_MS });
    await expect(session.getByTestId("last-response-heading")).toBeVisible({ timeout: ACT_WAIT_MS });
    await refusedOver(["option:1", "option:2"], "dev-menu's detail");
    await page.getByTestId("detail-back").click();
    await expect(session).toHaveCount(0);

    // The steward's detail: its Digest, and the panel of its question, with the letters.
    await conductorRow(page, STEWARD).getByTestId("row-open").click();
    const steward = page.getByTestId("steward-detail");
    await expect(steward).toHaveAttribute("data-steward", STEWARD);
    for (const key of ["A", "B"]) await expect(optionOf(panelOf(steward, STEWARD_QUESTION), key)).toBeVisible({ timeout: ACT_WAIT_MS });
    await expect(steward.getByTestId("steward-digest")).toBeEnabled({ timeout: ACT_WAIT_MS });
    await refusedOver(["option:A", "option:B", "steward-digest"], "the steward's detail");
  } finally {
    await lift();
  }
  // Each Chat was refused by the test and reached hera in no form; nothing was written to any item; and the
  // browser wrote one line for each refusal.
  expect(seen.responses("POST", "/v1/chats").map((answer) => answer.status), "the two Chats, which the test refused").toEqual([CHAT_REFUSED.status, CHAT_REFUSED.status]);
  expect(itemWrites(seen), "the writes to items").toEqual([]);
  expect(takeLines(guard, UNPROCESSABLE_LINE), "the browser's lines for the staged refusals").toBe(2);
});

// A detail's wait, under the page's stopped clock (W7's Task 34; what W4 left to a browser: the stillness of
// src/core/side/panels.ts, one clock for every control of a detail that starts a write). On the steward's detail,
// which holds the panel of its open question and its Digest. The detail's first drawing puts its panels where
// another screen's controls stood, and moves the clock: a tap on the panel's option A and one on Digest, each at
// the control's own point and inside that wait, write nothing, and both are drawn waiting for as long as the clock
// stands. Once the settle time was let pass both take a press, and one press on Digest is one POST, which hera
// holds. A Digest's answer moves the clock again, whatever it was: the option waits anew, and a tap on it inside
// that wait writes nothing either. The Digest is undone inside its hold, so that nothing reaches the steward's
// pane; and were the page ever to answer the steward's question here, hera is not to receive it, since the fleet
// asks that question once: every write to it is cut on its way, and is noted all the same, which fails the case.
// A finger's tap in the phone projects and a mouse's click in the desktop ones, on a device of the test's own,
// under a hold of 5 s, whose clock is the test's.
test("aDetailsOptionAndDigestTakeNoTapForTheSettleTimeAfterThePanelsChanged", async ({ fresh }, info) => {
  test.setTimeout(OWN_DEVICE_MS);
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  const { page, seen } = await ownDevice(fresh, HOLD_S);
  await stewardsQuestionIsOpen(page);
  await page.route((url) => url.pathname.startsWith("/v1/items/" + STEWARD_QUESTION + "/"), (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
  await openFleet(page);
  const row = conductorRow(page, STEWARD).getByTestId("row-open");
  await expect(row).toBeVisible();
  const detail = page.getByTestId("steward-detail"), undo = page.getByTestId("strip-undo");
  const letter = optionOf(panelOf(detail, STEWARD_QUESTION), "A"), digest = detail.getByTestId("steward-digest");
  const typed = typedIn(STEWARD_PANE);
  // A tap at the middle of `control`, whatever state it is drawn in: a finger's on a phone, a mouse's click elsewhere.
  const tapAt = async (control: Locator): Promise<void> => {
    await control.scrollIntoViewIfNeeded();
    const at = await middleOf(control);
    if (info.project.name.endsWith("-phone")) await page.touchscreen.tap(at.x, at.y);
    else await page.mouse.click(at.x, at.y);
  };
  // `control` is drawn waiting: disabled, and saying that it is busy.
  const waits = async (control: Locator, when: string): Promise<void> => {
    await expect(control, when).toBeDisabled();
    await expect(control, when).toHaveAttribute("aria-busy", "true");
  };
  const digests = (): unknown[] => seen.bodies("POST", "/digest");

  // The page's clock stands from here on: the detail's wait begins with its drawing, and none of it passes unasked.
  await stopClock(page);
  await row.click();
  await letPass(page, FRAMES_MS);
  await expect(detail).toHaveAttribute("data-steward", STEWARD);
  await expect(letter).toBeVisible({ timeout: ACT_WAIT_MS });
  await expect(digest).toBeVisible({ timeout: ACT_WAIT_MS });
  // A tap on the option and one on Digest, inside the wait of the detail's first drawing: nothing is written.
  await tapAt(letter);
  await tapAt(digest);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(itemWrites(seen), "a tap on a panel's option inside the wait of the detail's first drawing").toEqual([]);
  expect(digests(), "a tap on Digest inside the wait of the detail's first drawing").toEqual([]);
  await waits(letter, "the option, while the clock stands inside the wait");
  await waits(digest, "Digest, while the clock stands inside the wait");

  // Once the wait has had its time both take a press, and one press on Digest is one POST, which hera holds.
  await letPass(page, SETTLE_MS);
  await expect(letter).toBeEnabled();
  await expect(digest).toBeEnabled();
  await digest.click();
  const hold = await holdOf(seen, "/digest", 1);
  await expect(undo).toBeVisible();
  await undo.click();
  await cancelled(seen, hold);
  // The Digest's answer moved the detail's clock: the option waits anew, and a tap on it inside that wait writes nothing.
  await waits(letter, "the option, after a Digest's answer");
  await tapAt(letter);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(itemWrites(seen), "a tap on a panel's option inside the wait that a Digest's answer began").toEqual([]);
  await letPass(page, SETTLE_MS);
  await expect(letter).toBeEnabled();

  // The one press was one Digest, and stays one past the hold's time; nothing of it reaches the steward's pane.
  await page.clock.resume();
  sentOnce(seen, "/digest");
  await page.waitForTimeout(AFTER_UNDO_MS);
  expect(typedIn(STEWARD_PANE), "nothing was typed into the steward's pane").toEqual(typed);
  sentOnce(seen, "/digest");
  expect(itemWrites(seen), "the writes to items").toEqual([]);
});
