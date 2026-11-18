// The runbook's dialog run, its rows that concern items (app/README.md:
// "Phase 2A's dialog run", rows 2 to 6, 12 and 13), against the fixture
// fleet, in both engines: a Reply on the menu's card, sent and undone; Chat
// about this; the permission dialog's Yes, and its No, then chat; the same
// paths with hera unreachable; the keys; and a protected poll, which a digit
// arms and only Return sends. web/README.md, "The W2 runbook rows", names
// the row each test stands for.
//
// The run has one fleet, which the four projects use one after another, and
// a question that one test answered stays answered. So each test asks for
// its question first (`openForm`, `declare`), and ends with its own write
// settled: undone inside its hold, or applied and seen in the pane.
import type { Locator, Page } from "@playwright/test";
import { expect, LIVE_WAIT_MS, paced, takeViolations, test } from "./fixtures";
import type { Guard } from "./fixtures";
import { readEnv } from "./support/env";
import { declare, fleetFile, openForm, paneText, scan } from "./support/fleet";
import { dump, goOffline, goOnline, setHold, takeCutLines, watch } from "./support/page";

// How long one action of a test's page may take: a control that never comes fails its own step, and not the whole test.
const ACT_WAIT_MS = 20_000;
// How long a row has to come after the fleet was asked: a pass by hand is made at once, and the fleet's loop scans every 60 s.
const ROW_WAIT_MS = 90_000;
// The hold of a test that undoes, in seconds; how long hera has to take a write; and how long an applied write has to be recorded and typed.
const HOLD_S = 5;
const WRITE_WAIT_MS = 15_000;
const RECORDED_WAIT_MS = 20_000;
// How long after an Undo a pane is read again: longer than the hold that was undone.
const AFTER_UNDO_MS = 6_000;
// How long a protected poll stays armed before the test looks for a request that must not have gone.
const ARMED_FOR_MS = 3_000;
// A hand's time between an item's drawing and a key. The page takes a key for a screen once the frame that drew it
// is painted; and an item that took another's place keeps its controls waiting, its keys with them, for 300 ms that
// begin with that frame.
const HAND_MS = 800;

// The Reply of rows 2 and 3, and the text of row 6's No, then chat.
const REPLY = "Strict, with the audit log on";
const INSTEAD = "Run only the fast tests.";
// What dev-menu's pane shows while its menu is open: the menu's last line.
const MENU_OPEN = "Enter to select";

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

// How often `text` stands in `whole`.
function times(whole: string, text: string): number {
  return whole.split(text).length - 1;
}

// A pane's text, awaited until it holds `text`.
async function paneHolds(title: string, text: string): Promise<void> {
  await expect.poll(() => paneText(title), { message: "the pane of " + title + " holds: " + text, timeout: RECORDED_WAIT_MS }).toContain(text);
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("row2ReplyOnTheMenusCard", async ({ page }) => {
  openForm("dev-menu");
  await openStream(page);
  await open(page, question(page, "dev-menu"));
  const line = page.getByTestId("strip-line");
  await page.getByTestId("escape-reply").click();
  await page.getByTestId("sheet-text").fill(REPLY);
  await page.getByTestId("sheet-send").click();
  await expect(line).toHaveText("Replied \u00B7 dev-menu");
  await expect(page.getByTestId("strip-undo")).toBeVisible();
  await expect(page.getByTestId("sheet")).toHaveCount(0);
  await expect(line).toHaveText("\u2713 Recorded", { timeout: RECORDED_WAIT_MS });
  // The router typed the text into the menu's own row for one, and the session took it as its answer.
  await paneHolds("dev-menu", "Using " + REPLY + " for the evaluation.");
});

test("row3ReplyUndoneInsideItsHold", async ({ page }) => {
  openForm("dev-menu");
  await openStream(page, HOLD_S);
  const id = await open(page, question(page, "dev-menu"));
  const before = paneText("dev-menu");
  expect(before).toContain(MENU_OPEN);
  await page.getByTestId("escape-reply").click();
  await page.getByTestId("sheet-text").fill(REPLY);
  await page.getByTestId("sheet-send").click();
  await expect(page.getByTestId("strip-line")).toHaveText("Replied \u00B7 dev-menu");
  await page.getByTestId("strip-undo").click();
  // Back on the item, and Reply opens on the text that was undone.
  await expect(page.getByTestId("strip-undo")).toHaveCount(0, { timeout: WRITE_WAIT_MS });
  await expect(page.getByTestId("item")).toHaveAttribute("data-item", id);
  await expect(page.getByTestId("escape-reply")).toBeEnabled({ timeout: WRITE_WAIT_MS });
  await page.getByTestId("escape-reply").click();
  await expect(page.getByTestId("sheet-text")).toHaveValue(REPLY);
  await page.getByTestId("sheet-cancel").click();
  await expect(page.getByTestId("sheet")).toHaveCount(0);
  // Nothing of it reaches the pane: its menu stands as it stood.
  await page.waitForTimeout(AFTER_UNDO_MS);
  expect(paneText("dev-menu")).toBe(before);
});

test("row4ChatAboutThis", async ({ page }) => {
  openForm("dev-menu");
  await openStream(page);
  await open(page, question(page, "dev-menu"));
  await page.getByTestId("escape-chat").click();
  await expect(page.getByTestId("strip-line")).toHaveText("Chat \u00B7 dev-menu");
  await expect(page.getByTestId("strip-undo")).toBeVisible();
  // The session's chat opens, a later plan's screen.
  await expect(page.getByTestId("later")).toHaveAttribute("data-view", "chat");
  // After the hold the menu takes its own Chat about this, and the session asks what to clarify.
  await paneHolds("dev-menu", "What would you like to clarify about the policy?");
});

test("row5ThePermissionDialogsYes", async ({ page }) => {
  openForm("dev-permission");
  await openStream(page);
  await open(page, question(page, "dev-permission"));
  const line = page.getByTestId("strip-line"), options = page.getByTestId("option");
  // The dialog's second row, always allow, is no option of the screen.
  await expect(options).toHaveCount(2);
  await expect(options.filter({ hasText: "don't ask again" })).toHaveCount(0);
  await options.and(page.locator('[data-key="1"]')).click();
  await expect(line).toHaveText("Answered 1 \u00B7 dev-permission");
  await expect(line).toHaveText("\u2713 Recorded", { timeout: RECORDED_WAIT_MS });
  await paneHolds("dev-permission", "The fixture tests pass.");
  expect(fleetFile("ALWAYS-ALLOW-CHOSEN"), "the dialog's always-allow row was never chosen").toBe(false);
});

test("row6NoThenChat", async ({ page }) => {
  openForm("dev-permission");
  await openStream(page);
  await open(page, question(page, "dev-permission"));
  await page.getByTestId("escape-chat").click();
  await expect(page.getByTestId("sheet-prompt")).toHaveText("What should the agent do instead?");
  await page.getByTestId("sheet-text").fill(INSTEAD);
  await page.getByTestId("sheet-send").click();
  await expect(page.getByTestId("strip-line")).toHaveText("No, then chat \u00B7 dev-permission");
  await paneHolds("dev-permission", "Understood: " + INSTEAD);
  expect(fleetFile("ALWAYS-ALLOW-CHOSEN"), "the dialog's always-allow row was never chosen").toBe(false);
});

test("row12TheSamePathsWithHeraUnreachable", async ({ page, guard }, info) => {
  openForm("dev-menu");
  openForm("dev-permission");
  await openStream(page);
  const menu = question(page, "dev-menu"), permission = question(page, "dev-permission");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(permission).toBeVisible({ timeout: ROW_WAIT_MS });
  await goOffline(page);
  const sheet = page.getByTestId("sheet"), field = page.getByTestId("sheet-text"), line = page.getByTestId("sheet-line");

  // A Reply: not sent, and the text stays in the sheet.
  await open(page, menu);
  await page.getByTestId("escape-reply").click();
  await field.fill(REPLY);
  await page.getByTestId("sheet-send").click();
  await expect(line).toHaveText("Not sent \u00B7 Send", { timeout: WRITE_WAIT_MS });
  await expect(field).toHaveValue(REPLY);
  await page.getByTestId("sheet-cancel").click();
  await expect(sheet).toHaveCount(0);

  // A No, then chat: the same.
  if (info.project.name.endsWith("-phone")) await page.getByTestId("item-back").click();
  await open(page, permission);
  await page.getByTestId("escape-chat").click();
  await field.fill(INSTEAD);
  await page.getByTestId("sheet-send").click();
  await expect(line).toHaveText("Not sent \u00B7 Send", { timeout: WRITE_WAIT_MS });
  await expect(field).toHaveValue(INSTEAD);
  await page.getByTestId("sheet-cancel").click();
  await expect(sheet).toHaveCount(0);

  // Neither waits in the outbox: the stream offers no review, and the store holds no entry.
  if (info.project.name.endsWith("-phone")) await page.getByTestId("item-back").click();
  await expect(menu).toBeVisible();
  await expect(page.getByTestId("review-row")).toHaveCount(0);
  const kept: unknown = JSON.parse(await dump(page));
  expect(member(member(kept, "stores"), "outbox")).toEqual([]);
  await goOnline(page);
  takeCutLines(guard);
});

test("row13TheKeys", async ({ page, profile }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a keyboard");
  openForm("dev-menu");
  openForm("dev-permission");
  const seen = watch(profile.context);
  await openStream(page, HOLD_S);
  const sheet = page.getByTestId("sheet"), field = page.getByTestId("sheet-text"), line = page.getByTestId("strip-line"), item = page.getByTestId("item");

  // R opens the Reply sheet, and Escape closes it with the text kept.
  const menu = await open(page, question(page, "dev-menu"));
  await page.waitForTimeout(HAND_MS);
  await page.keyboard.press("r");
  await expect(sheet).toHaveAttribute("data-sheet", "reply");
  await expect(field).toBeFocused();
  // The sheet opens on the item's draft, where an earlier test left one.
  await field.fill("");
  await page.keyboard.type(REPLY);
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await page.keyboard.press("r");
  await expect(field).toHaveValue(REPLY);
  // Cmd-Return sends, and Ctrl-Return as it does.
  await page.keyboard.press(info.project.name.startsWith("chromium") ? "Control+Enter" : "Meta+Enter");
  await expect(line).toHaveText("Replied \u00B7 dev-menu");
  await expect.poll(() => seen.bodies("POST", "/reply").map((body) => member(body, "text"))).toEqual([REPLY]);
  await page.getByTestId("strip-undo").click();
  await expect(page.getByTestId("strip-undo")).toHaveCount(0, { timeout: WRITE_WAIT_MS });
  await expect(item).toHaveAttribute("data-item", menu);

  // On the permission dialog Y arms the affirming option, and nothing is sent; Return answers, by the keyboard's path.
  const risky = await open(page, question(page, "dev-permission"));
  await page.waitForTimeout(HAND_MS);
  await page.keyboard.press("y");
  await expect(page.getByTestId("option").and(page.locator('[data-key="1"]'))).toHaveAttribute("data-armed", "true");
  await expect(page.getByTestId("bar-confirm")).toBeVisible();
  expect(seen.bodies("POST", "/answer")).toEqual([]);
  await page.keyboard.press("Enter");
  await expect(line).toHaveText("Answered 1 \u00B7 dev-permission");
  await expect.poll(() => seen.bodies("POST", "/answer").map((body) => [member(body, "choice"), member(body, "path")])).toEqual([["1", "keyboard"]]);
  await page.getByTestId("strip-undo").click();
  await expect(item).toHaveAttribute("data-item", risky, { timeout: WRITE_WAIT_MS });
  // C opens what the bar's Chat opens: here the sheet of a No, then chat.
  await expect(page.getByTestId("escape-chat")).toBeEnabled({ timeout: WRITE_WAIT_MS });
  await page.waitForTimeout(HAND_MS);
  await page.keyboard.press("c");
  await expect(sheet).toHaveAttribute("data-sheet", "no-then-chat");
  await expect(page.getByTestId("sheet-prompt")).toHaveText("What should the agent do instead?");
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  expect(seen.bodies("POST", "/answer")).toHaveLength(1);
});

test("aDigitOnAProtectedPollSendsNothingUntilReturn", async ({ page, profile, guard, browserName }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a keyboard");
  const typed = times(paneText("dev-prose"), "> Hold");
  const declared = declare("dev-prose", ["--ask", "Push the fixture branch now?", "--option", "A|Push now", "--option", "B|Hold", "--protected", "--blocking"]);
  scan();
  const seen = watch(profile.context);
  await openStream(page);
  const item = page.getByTestId("item"), option = (key: string): Locator => page.getByTestId("option").and(page.locator('[data-key="' + key + '"]'));
  // The item of a declared question carries its declaration's id.
  const asked = page.locator('[data-testid="row"][data-item="ask:' + declared + '"]');
  await expect(asked).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(asked.getByTestId("row-title")).toHaveText("dev-prose");
  // The pass walks the stream under its filter: here the polls that are risky or protected, of which the fleet has
  // this one. So J, which skips it, ends the pass, and K comes back to it.
  await page.getByTestId("filter-open").click();
  await page.locator('[data-testid="filter-kind"][data-kind="poll"]').check();
  await page.getByTestId("filter-risky").check();
  await page.getByTestId("filter-done").click();
  await expect(page.getByTestId("row")).toHaveCount(1);
  const id = await open(page, asked);
  await expect(page.getByTestId("panel-question")).toHaveText("Push the fixture branch now?");
  await page.waitForTimeout(HAND_MS);

  // A digit arms, and sends nothing.
  await page.keyboard.press("1");
  await expect(option("A")).toHaveAttribute("data-armed", "true");
  await page.waitForTimeout(ARMED_FOR_MS);
  expect(seen.bodies("POST", "/answer")).toEqual([]);
  // Away and back, nothing is armed.
  await page.keyboard.press("j");
  await expect(page.getByTestId("end-line")).toHaveText(/^End of stream \u00B7 1 skipped/);
  await page.keyboard.press("k");
  await expect(item).toHaveAttribute("data-item", id);
  await page.waitForTimeout(HAND_MS);
  await expect(item.locator("[data-armed]")).toHaveCount(0);
  await expect(page.getByTestId("bar-confirm")).toHaveCount(0);
  // Another digit arms its own option, and Return sends that one, once.
  await page.keyboard.press("2");
  await expect(option("B")).toHaveAttribute("data-armed", "true");
  await page.keyboard.press("Enter");
  await expect.poll(() => seen.responses("POST", "/answer").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  expect(seen.bodies("POST", "/answer").map((body) => [member(body, "choice"), member(body, "path")])).toEqual([["B", "keyboard"]]);
  // The session takes the answer in its pane.
  await expect.poll(() => times(paneText("dev-prose"), "> Hold"), { message: "dev-prose's pane holds the answer, typed once more", timeout: RECORDED_WAIT_MS }).toBe(typed + 1);
  expect(seen.bodies("POST", "/answer")).toHaveLength(1);
  await takeSelectReports(guard, browserName, 1);
});
