// The runbook's rows for the item (app/README.md: "Task 40's steps", step 2,
// and what the item's screen owes the design), against the fixture fleet, in
// both engines: an option's tap held, recorded, and seen in the pane; an Undo
// inside the hold, after which nothing reaches the pane; the screen as the
// design draws it, for a menu and for a permission dialog; a notice read and
// the pass taken to its end; a link to an item the page does not hold (D14);
// and the screens that later plans fill. web/README.md, "The W2 runbook
// rows", names the row each test stands for.
//
// The run has one fleet, which the four projects use one after another: the
// steward's question is asked once for each fleet, so no test here lets an
// answer to it go, and a notice that was read stays read, so the test that
// reads one makes its own.
import type { Locator, Page } from "@playwright/test";
import { expect, LIVE_WAIT_MS, paced, takeLines, takeViolations, test } from "./fixtures";
import type { Guard } from "./fixtures";
import { readEnv } from "./support/env";
import { fleet, openForm, paneText, scan } from "./support/fleet";
import { goOffline, goOnline, setHold, takeCutLines, watch } from "./support/page";

// How long one action of a test's page may take: a control that never comes fails its own step, and not the whole test.
const ACT_WAIT_MS = 20_000;
// How long a row has to come or to go after the fleet was asked: a pass by hand is made at once, and the fleet's loop scans every 60 s.
const ROW_WAIT_MS = 90_000;
// The hold of a test that undoes, in seconds; how long hera has to take a write; and how long an applied answer has to be recorded.
const HOLD_S = 5;
const WRITE_WAIT_MS = 15_000;
const RECORDED_WAIT_MS = 20_000;
// How long after an Undo the steward's pane is read again: longer than the hold that was undone.
const AFTER_UNDO_MS = 8_000;

// The steward's question, which the fleet asks once.
const STEWARD_QUESTION = "stq:dev-steward:dev-1";
// A tag in form that names no item.
const NO_SUCH_TAG = "0000000000000000";
// The browser's own line in the console for hera's 404, which a tag that names no item is answered with.
const NOT_FOUND_LINE = "Failed to load resource: the server responded with a status of 404 (Not Found)";

// The kinds of row that ask a question: a session's chat has its session's title too.
const QUESTIONS = '[data-testid="row"]:is([data-kind="poll"], [data-kind="yesno"])';

// The row of the question that the session `title` asks: the last of that title among the polls and the yes/no rows.
function question(page: Page, title: string): Locator {
  const named = page.getByTestId("row-title").and(page.getByText(title, { exact: true }));
  return page.locator(QUESTIONS).filter({ has: named }).last();
}

async function live(page: Page): Promise<void> {
  await expect(page.getByTestId("freshness")).toHaveAttribute("data-state", "live", { timeout: LIVE_WAIT_MS });
}

// The page at the stream, live; with `hold`, the hold of its writes set to that many seconds first.
async function openStream(page: Page, hold?: number): Promise<void> {
  page.setDefaultTimeout(ACT_WAIT_MS);
  await paced(page);
  await page.goto("/stream");
  await live(page);
  if (hold === undefined) return;
  await setHold(page, hold);
  await live(page);
}

// Where a row's own control is pressed: at its start. Under a pointer that hovers, the row's own buttons lie over
// its far end, and a press at its middle can land on one of them.
const ROW_START = { x: 20, y: 20 };

// The row `row` opened by its own control, once it is there, and awaited until the item's screen shows its item
// under the bar `bar`, an open question's unless another is named. The item's id is given back.
async function open(page: Page, row: Locator, bar: string = "options"): Promise<string> {
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await row.getAttribute("data-item")) ?? "";
  await row.getByTestId("row-open").click({ position: ROW_START });
  await expect(page.getByTestId("item")).toHaveAttribute("data-item", id);
  await expect(page.getByTestId("item"), "the bar of the item of " + id).toHaveAttribute("data-bar", bar);
  return id;
}

// WebKit reports each select it draws as an inline style of its own making (`style-src-attr`), though no source of
// the client writes a style: the engine's doing, as Playwright's build of it has it, and a finding against the
// filter's form, which draws four selects. Chromium reports none.
const SELECT_REPORT = "style-src-attr inline";
const FILTER_SELECTS = 4;

// The engine's reports for the filter's selects, the filter drawn `drawings` times, taken out of the guard: in
// WebKit exactly those, each with the engine's own line in the console, and in Chromium none.
async function takeSelectReports(guard: Guard, engine: string, drawings: number): Promise<void> {
  const reports = engine === "webkit" ? Array.from({ length: FILTER_SELECTS * drawings }, () => SELECT_REPORT) : [];
  expect(await takeViolations(guard, reports), "the engine's own line for each report").toHaveLength(reports.length);
}

// A member of a JSON object, as a test reads a body or an answer.
function member(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("anOptionTapIsHeldThenRecordedAndThePaneMovesOn", async ({ page }) => {
  openForm("dev-menu");
  await openStream(page);
  const id = await open(page, question(page, "dev-menu"));
  const line = page.getByTestId("strip-line");
  await page.getByTestId("option").and(page.locator('[data-key="2"]')).click();
  await expect(line).toHaveText("Answered 2 \u00B7 dev-menu");
  await expect(page.getByTestId("strip-undo")).toBeVisible();
  // The pass has moved on at the tap.
  await expect(page.getByTestId("item")).not.toHaveAttribute("data-item", id);
  await expect(line).toHaveText("\u2713 Recorded", { timeout: RECORDED_WAIT_MS });
  await expect(page.getByTestId("strip-undo")).toHaveCount(0);
  expect(paneText("dev-menu")).toContain("Using Permissive for the evaluation.");
});

test("anUndoInsideTheHoldSendsNothing", async ({ page, profile }, info) => {
  const seen = watch(profile.context);
  await openStream(page, HOLD_S);
  const before = paneText("conductor-dev-steward");
  await open(page, question(page, "dev-steward"));
  const item = page.getByTestId("item"), line = page.getByTestId("strip-line");
  await expect(item).toHaveAttribute("data-item", STEWARD_QUESTION);
  // The strip's Undo, and in the desktop projects Z, each on an answer of its own.
  const undos = info.project.name.endsWith("-phone") ? ["strip"] : ["strip", "z"];
  for (const [count, by] of undos.entries()) {
    await page.getByTestId("option").and(page.locator('[data-key="A"]')).click();
    await expect(line).toHaveText("Answered A \u00B7 dev-steward");
    await expect.poll(() => seen.responses("POST", "/answer").length, { timeout: WRITE_WAIT_MS }).toBe(count + 1);
    const hold = member(seen.responses("POST", "/answer")[count]?.json, "hold_id");
    if (by === "z") await page.keyboard.press("z");
    else await page.getByTestId("strip-undo").click();
    // Back on the question, and hera says that the hold is cancelled.
    await expect(item).toHaveAttribute("data-item", STEWARD_QUESTION, { timeout: WRITE_WAIT_MS });
    await expect(page.getByTestId("option").and(page.locator('[data-key="A"]'))).toBeEnabled({ timeout: WRITE_WAIT_MS });
    await expect.poll(() => seen.responses("DELETE", "/v1/holds/" + String(hold)), { timeout: WRITE_WAIT_MS })
      .toEqual([{ status: 200, json: expect.objectContaining({ state: "cancelled", target: STEWARD_QUESTION }) }]);
  }
  // Nothing of an undone answer reaches the steward's pane.
  await page.waitForTimeout(AFTER_UNDO_MS);
  expect(paneText("conductor-dev-steward")).toBe(before);
});

test("theItemScreenReadsAsTheDesignDrawsIt", async ({ page }, info) => {
  openForm("dev-menu");
  openForm("dev-permission");
  await openStream(page);
  const options = page.getByTestId("option");

  await open(page, question(page, "dev-menu"));
  await expect(page.getByTestId("item-header")).toHaveText(/^POLL \u00B7 dev-menu \u00B7 hera \u00B7 /);
  await expect(page.getByTestId("item-status")).toHaveText(/^Waiting at a menu for/);
  await expect(page.getByTestId("panel-question")).toHaveText("Which policy should be used for this evaluation?");
  await expect(page.getByTestId("panel-default")).toHaveText("No deadline. The session waits.");
  await expect(options.first()).toHaveAttribute("data-recommended", "true");
  await expect(page.getByTestId("item-context")).toHaveAttribute("data-format", "pane");
  await expect(page.getByTestId("item-position")).toHaveText(/^\d+ of \d+$/);

  // Under 700 CSS pixels the item's screen is the one pane, and the list is behind it.
  if (info.project.name.endsWith("-phone")) await page.getByTestId("item-back").click();
  await open(page, question(page, "dev-permission"));
  await expect(page.getByTestId("item-header")).toHaveText(/^YES\/NO ! \u00B7 dev-permission \u00B7 hera \u00B7 /);
  await expect(page.getByTestId("panel-command")).toContainText("pytest -q gateway/tests");
  // The refusing option stands first, and Chat is No, then chat.
  await expect(options.first()).toHaveAttribute("data-key", "3");
  await expect(options.first().locator(".item-option-label")).toHaveText("No");
  await expect(page.getByTestId("escape-chat")).toHaveText("Chat (No, then chat)");
});

test("aNoticeIsReadAndThePassGoesOn", async ({ page, guard, browserName }, info) => {
  // A notice of this test's own: a key withheld from dev-limited, for a reason no other test gave.
  const reason = "e2e " + info.project.name + " " + String(Date.now());
  fleet(["set", "dev-limited", "hold=none"]);
  scan();
  const set = fleet(["set", "dev-limited", "hold=" + reason]);
  expect(set.status, set.stderr).toBe(0);
  scan();
  try {
    await openStream(page);
    const notice = page.locator('[data-testid="row"][data-kind="notice"]').filter({ hasText: reason });
    await expect(notice).toBeVisible({ timeout: ROW_WAIT_MS });
    // The pass walks the stream under its filter, here the notices alone. Unfiltered it would come to a session's
    // chat that waits on John, whose screen is a later plan's and has no way on.
    await page.getByTestId("filter-open").click();
    await page.locator('[data-testid="filter-kind"][data-kind="notice"]').check();
    await page.getByTestId("filter-done").click();
    await expect(page.getByTestId("filter-bar")).toBeVisible();
    const id = await open(page, notice, "notice");
    await expect(page.getByTestId("bar-next")).toBeVisible();
    await page.getByTestId("item-menu").click();
    await page.getByTestId("menu-read").click();
    await expect(page.getByTestId("strip-line")).toHaveText("Marked read \u00B7 dev-limited");
    await expect(page.getByTestId("item")).not.toHaveAttribute("data-item", id);
    // The down chevron skips each item that is left, to the end of the pass.
    const end = page.getByTestId("end-line");
    for (let skips = 0; skips < 40 && (await end.count()) === 0; skips += 1) {
      const shown = await page.getByTestId("item").getAttribute("data-item");
      if (shown === null) break;
      await page.getByTestId("item-next").click();
      await expect(page.getByTestId("item")).not.toHaveAttribute("data-item", shown);
    }
    await expect(end).toHaveText(/^End of stream/);
    await takeSelectReports(guard, browserName, 1);
  } finally {
    fleet(["set", "dev-limited", "hold=none"]);
  }
});

test("aLinkToAnItemThePageDoesNotHoldIsReadByItsTag", async ({ page, guard }) => {
  openForm("dev-menu");
  await openStream(page);
  // The tag of dev-menu's item is the one its row's route names.
  await open(page, question(page, "dev-menu"));
  const tag = /^\/item\/([0-9a-f]{16})$/.exec(new URL(page.url()).pathname)?.[1] ?? "";
  expect(tag, "the tag in the path of the item's route").not.toBe("");
  // The item answered: it leaves the stream, and the page keeps it no more.
  await page.getByTestId("option").and(page.locator('[data-key="1"]')).click();
  await expect(page.getByTestId("strip-line")).toHaveText("\u2713 Recorded", { timeout: RECORDED_WAIT_MS });

  // A page opened at the item's link reads it from hera by its tag.
  await paced(page);
  await page.goto("/item/" + tag);
  await expect(page.getByTestId("item")).toHaveAttribute("data-bar", "resolved", { timeout: LIVE_WAIT_MS });

  // A tag that names no item: the stream, with its line.
  await paced(page);
  await page.goto("/item/" + NO_SUCH_TAG);
  await expect(page.getByTestId("stream-line")).toHaveText("No item for that link.", { timeout: LIVE_WAIT_MS });
  await expect(page).toHaveURL(/\/stream$/);
  await expect(page.getByTestId("item")).toHaveCount(0);
  await live(page);
  // hera's 404 for the tag is the test's own doing.
  await expect.poll(() => guard.console, "the browser's line for hera's 404").toContain(NOT_FOUND_LINE);
  expect(takeLines(guard, NOT_FOUND_LINE)).toBe(1);

  // Offline, the same address says that the item opens when hera answers.
  await goOffline(page);
  await paced(page);
  await page.goto("/item/" + NO_SUCH_TAG);
  await expect(page.getByTestId("stream-line")).toHaveText("Offline: that item opens when hera answers.", { timeout: LIVE_WAIT_MS });
  await expect(page).toHaveURL(/\/stream$/);
  await goOnline(page);
  takeCutLines(guard);
});

test("thePaneTheChatAndTheSessionOpenTheirLaterScreens", async ({ page }, info) => {
  openForm("dev-menu");
  await openStream(page);
  const later = page.getByTestId("later"), item = page.getByTestId("item");
  const state = (): Promise<unknown> => page.evaluate(() => history.state as unknown);

  // The Pane button pushes the pane over the item, and Back returns to the item.
  const id = await open(page, question(page, "dev-menu"));
  await page.getByTestId("item-pane").click();
  await expect(later).toHaveAttribute("data-view", "pane");
  const pane = await state();
  expect(pane).toEqual({ v: 1, item_id: id, session_id: expect.stringMatching(/^[0-9a-f]{8}-\d+$/), view: "pane" });
  await page.getByTestId("later-back").click();
  await expect(item).toHaveAttribute("data-item", id);

  // The asker's title pushes its session over the item.
  await page.getByTestId("item-asker").click();
  await expect(later).toHaveAttribute("data-view", "session");
  expect(await state()).toEqual({ v: 1, session_id: member(pane, "session_id"), view: "session" });
  await page.getByTestId("later-back").click();
  await expect(item).toHaveAttribute("data-item", id);

  // Chat with the session, from the menu of the steward's item, opens the session's chat, an item of its own.
  if (info.project.name.endsWith("-phone")) await page.getByTestId("item-back").click();
  await open(page, question(page, "dev-steward"));
  await page.getByTestId("item-menu").click();
  await page.getByTestId("menu-chat").click();
  await expect(later).toHaveAttribute("data-view", "chat");
  await expect(page).toHaveURL(/\/item\/[0-9a-f]{16}$/);
  expect(await state()).toEqual({ v: 1, item_id: expect.stringMatching(/^chat:[0-9a-f]{8}-\d+$/) });
});
