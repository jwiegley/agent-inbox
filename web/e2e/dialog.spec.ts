// The runbook's dialog run, its rows that concern items (app/README.md:
// "Phase 2A's dialog run", rows 2 to 6, 12 and 13), against the fixture
// fleet, in both engines: a Reply on the menu's card, sent and undone; Chat
// about this; the permission dialog's Yes, and its No, then chat; the same
// paths with hera unreachable; the keys; a protected poll, which a digit
// arms and only Return sends; and Return, which confirms the armed answer
// and no other, wherever the focus is. web/README.md, "The W2 runbook rows",
// names the row each test stands for.
//
// No, then chat is the router copy's to take (C8.9's `no_then_chat`): the
// copy of abe264a takes it, and the director's corrected line, 01a6eb0, does
// not. Each case of it reads the copy's capability first and holds either
// way: with it, the sheet, the strip and the pane's reply; without it, what
// the app shows in its place, the dialog's Chat disabled under hera's reason
// and no sheet (web/README.md, "The two router copies").
//
// The run has one fleet, which the four projects use one after another, and
// a question that one test answered stays answered. So each test asks for
// its question first (`openForm`, `declare`), and ends with its own write
// settled: undone inside its hold, or applied and seen in the pane.
import type { Locator } from "@playwright/test";
import { expect, pairIn, test } from "./fixtures";
import { carriesNoThenChat } from "./support/chat";
import { readEnv } from "./support/env";
import { declare, fleetFile, MENU_OPEN, openForm, paneHolds, paneText, scan, typedIn, typedOnce } from "./support/fleet";
import { uniqueName } from "./support/gateway";
import {
  chatNeedsThePane, dump, goOffline, goOnline, HAND_MS, HOLD_S, itemWrites, member, open, openItem, openStream, question, RECORDED_WAIT_MS,
  ROW_WAIT_MS, takeCutLines, takeSelectReports, watch, WRITE_WAIT_MS,
} from "./support/page";

// How long after an Undo a pane is read again: longer than the hold that was undone.
const AFTER_UNDO_MS = 6_000;
// How long a protected poll stays armed before the test looks for a request that must not have gone.
const ARMED_FOR_MS = 3_000;
// What dev-permission's pane shows while its dialog is open.
const DIALOG_OPEN = "Do you want to proceed?";
// A test that pairs a device of its own, waits for two questions, and answers and undoes three times on it.
const OWN_DEVICE_MS = 240_000;

// The Reply of rows 2 and 3, and the text of row 6's No, then chat.
const REPLY = "Strict, with the audit log on";
const INSTEAD = "Run only the fast tests.";

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("row2ReplyOnTheMenusCard", async ({ page }) => {
  openForm("dev-menu");
  await openStream(page);
  await openItem(page, "dev-menu");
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
  const id = await openItem(page, "dev-menu");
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
  await openItem(page, "dev-menu");
  await page.getByTestId("escape-chat").click();
  await expect(page.getByTestId("strip-line")).toHaveText("Chat \u00B7 dev-menu");
  await expect(page.getByTestId("strip-undo")).toBeVisible();
  // The session's chat opens on the chat's own screen, an item of its own, once hera has taken the held Chat.
  await expect(page.getByTestId("chat")).toHaveAttribute("data-item", /^chat:[0-9a-f]{8}-\d+$/, { timeout: WRITE_WAIT_MS });
  // After the hold the menu takes its own Chat about this, and the session asks what to clarify.
  await paneHolds("dev-menu", "What would you like to clarify about the policy?");
});

test("row5ThePermissionDialogsYes", async ({ page }) => {
  openForm("dev-permission");
  await openStream(page);
  await openItem(page, "dev-permission");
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

test("row6NoThenChat", async ({ page, profile }) => {
  openForm("dev-permission");
  const seen = watch(profile.context);
  await openStream(page);
  const carried = await carriesNoThenChat(page);
  await openItem(page, "dev-permission");
  if (!carried) {
    // The copy takes no No, then chat: the dialog's Chat is there, disabled under hera's reason, and a press of it
    // opens no sheet and writes nothing; the dialog stands in its pane, with its two answers on the screen.
    await chatNeedsThePane(page);
    await page.getByTestId("escape-chat").click({ force: true });
    await page.waitForTimeout(HAND_MS);
    await expect(page.getByTestId("sheet")).toHaveCount(0);
    await expect(page.getByTestId("option")).toHaveCount(2);
    expect(itemWrites(seen)).toEqual([]);
    expect(paneText("dev-permission")).toContain(DIALOG_OPEN);
    expect(fleetFile("ALWAYS-ALLOW-CHOSEN"), "the dialog's always-allow row was never chosen").toBe(false);
    return;
  }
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
  const carried = await carriesNoThenChat(page);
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

  // A No, then chat: the same. Where the copy takes none, the dialog's Chat is disabled offline as it is with hera
  // in reach, under the reason hera gave, and there is no sheet to keep a text in.
  if (info.project.name.endsWith("-phone")) await page.getByTestId("item-back").click();
  await open(page, permission);
  if (carried) {
    await page.getByTestId("escape-chat").click();
    await field.fill(INSTEAD);
    await page.getByTestId("sheet-send").click();
    await expect(line).toHaveText("Not sent \u00B7 Send", { timeout: WRITE_WAIT_MS });
    await expect(field).toHaveValue(INSTEAD);
    await page.getByTestId("sheet-cancel").click();
  } else {
    await chatNeedsThePane(page);
  }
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
  const carried = await carriesNoThenChat(page);
  const sheet = page.getByTestId("sheet"), field = page.getByTestId("sheet-text"), line = page.getByTestId("strip-line"), item = page.getByTestId("item");

  // R opens the Reply sheet, and Escape closes it with the text kept.
  const menu = await openItem(page, "dev-menu");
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
  const risky = await openItem(page, "dev-permission");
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
  // C opens what the bar's Chat opens: here the sheet of a No, then chat. Where the copy takes none, the bar's Chat
  // is disabled and C opens nothing: the screen is awaited by its first option, which takes a press again once the
  // undone answer has left it.
  if (carried) {
    await expect(page.getByTestId("escape-chat")).toBeEnabled({ timeout: WRITE_WAIT_MS });
    await page.waitForTimeout(HAND_MS);
    await page.keyboard.press("c");
    await expect(sheet).toHaveAttribute("data-sheet", "no-then-chat");
    await expect(page.getByTestId("sheet-prompt")).toHaveText("What should the agent do instead?");
    await page.keyboard.press("Escape");
  } else {
    await expect(page.getByTestId("option").and(page.locator('[data-key="1"]'))).toBeEnabled({ timeout: WRITE_WAIT_MS });
    await chatNeedsThePane(page);
    await page.waitForTimeout(HAND_MS);
    await page.keyboard.press("c");
    await page.waitForTimeout(HAND_MS);
    await expect(item).toHaveAttribute("data-item", risky);
    expect(seen.bodies("POST", "/chat")).toEqual([]);
  }
  await expect(sheet).toHaveCount(0);
  expect(seen.bodies("POST", "/answer")).toHaveLength(1);
  // The sheet's send key sent the Reply once, and nothing else was written.
  expect(seen.bodies("POST", "/reply")).toHaveLength(1);
});

test("returnConfirmsTheArmedAnswerWhereverTheFocusIs", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a keyboard");
  test.setTimeout(OWN_DEVICE_MS);
  openForm("dev-permission");
  const typed = typedIn("dev-prose");
  const declared = declare("dev-prose", ["--ask", "Keep the fixture answer armed?", "--option", "A|Keep", "--option", "B|Let go", "--protected", "--blocking"]);
  scan();
  // A device of the test's own: hera gives one device two risky answers a minute and five typed operations at
  // once, which the tests before this one have drawn on.
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("armed"));
  await openStream(page, HOLD_S);
  const item = page.getByTestId("item"), line = page.getByTestId("strip-line"), selected = page.locator('[data-testid="row"][data-selected="true"]');
  const option = (key: string): Locator => page.getByTestId("option").and(page.locator('[data-key="' + key + '"]'));
  const permission = question(page, "dev-permission"), poll = page.locator('[data-testid="row"][data-item="ask:' + declared + '"]'), control = poll.getByTestId("row-open");
  await expect(permission).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(poll).toBeVisible({ timeout: ROW_WAIT_MS });
  const asked = "ask:" + declared, risky = (await permission.getAttribute("data-item")) ?? "";
  const answers = (): unknown[] => seen.bodies("POST", "/answer").map((body) => [member(body, "choice"), member(body, "path")]);
  // An answer to the item `id` undone inside its hold: back on that item, whose options take a press again.
  const undo = async (id: string, key: string): Promise<void> => {
    await page.getByTestId("strip-undo").click();
    await expect(item).toHaveAttribute("data-item", id, { timeout: WRITE_WAIT_MS });
    await expect(option(key)).toBeEnabled({ timeout: WRITE_WAIT_MS });
    await expect(page.getByTestId("strip-undo")).toHaveCount(0, { timeout: WRITE_WAIT_MS });
  };

  // The protected poll, opened by J and Return: its row keeps the focus in the list beside it. A digit arms an
  // option, and Return, on that row's control, confirms the armed option: it does not press the control.
  const rows = await page.getByTestId("row").count();
  for (let presses = 0; presses < rows; presses += 1) {
    if ((await selected.count()) === 1 && (await selected.getAttribute("data-item")) === asked) break;
    await page.keyboard.press("j");
  }
  await expect(poll).toHaveAttribute("data-selected", "true");
  await page.keyboard.press("Enter");
  await expect(item).toHaveAttribute("data-item", asked);
  await page.waitForTimeout(HAND_MS);
  await page.keyboard.press("1");
  await expect(option("A")).toHaveAttribute("data-armed", "true");
  await expect(control).toBeFocused();
  expect(answers()).toEqual([]);
  await page.keyboard.press("Enter");
  await expect(line).toHaveText("Answered A \u00B7 dev-prose");
  await expect.poll(answers).toEqual([["A", "keyboard"]]);
  await undo(asked, "A");

  // Opened by a click on its row, with the focus on the row's control, where a click leaves it in Chromium: the same.
  await page.waitForTimeout(HAND_MS);
  await page.keyboard.press("Escape");
  await expect(item).toHaveCount(0);
  await open(page, poll);
  await control.focus();
  await page.waitForTimeout(HAND_MS);
  await page.keyboard.press("2");
  await expect(option("B")).toHaveAttribute("data-armed", "true");
  await expect(control).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(line).toHaveText("Answered B \u00B7 dev-prose");
  await expect.poll(answers).toEqual([["A", "keyboard"], ["B", "keyboard"]]);
  await undo(asked, "B");

  // On the permission dialog the focus is moved by Tab from the refusing option's button onto the affirming one's,
  // and N arms the refusing option: Return sends the armed one, by the keyboard's path, and does not press the
  // button that has the focus.
  await page.waitForTimeout(HAND_MS);
  await page.keyboard.press("Escape");
  await expect(item).toHaveCount(0);
  await open(page, permission);
  await page.waitForTimeout(HAND_MS);
  await option("3").focus();
  await page.keyboard.press("Tab");
  await expect(option("1")).toBeFocused();
  await page.keyboard.press("n");
  await expect(option("3")).toHaveAttribute("data-armed", "true");
  await expect(option("1")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(line).toHaveText("Answered 3 \u00B7 dev-permission");
  await expect.poll(answers).toEqual([["A", "keyboard"], ["B", "keyboard"], ["3", "keyboard"]]);
  await undo(risky, "3");

  // Nothing of the three undone answers reaches a pane: the dialog stands, and the poll's session was typed nothing.
  await page.waitForTimeout(AFTER_UNDO_MS);
  expect(paneText("dev-permission")).toContain(DIALOG_OPEN);
  expect(typedIn("dev-prose"), "nothing was typed for the poll").toEqual(typed);
  expect(answers()).toHaveLength(3);
  expect(seen.responses("POST", "/answer").map((answer) => answer.status), "hera took each of the three, and held it").toEqual([202, 202, 202]);
  expect(fleetFile("ALWAYS-ALLOW-CHOSEN"), "the dialog's always-allow row was never chosen").toBe(false);
  // The poll is answered for good, so that the session's next question finds no other of its own standing.
  await page.keyboard.press("Escape");
  await expect(item).toHaveCount(0);
  await open(page, poll);
  await option("A").click();
  await typedOnce("dev-prose", typed, "> Keep");
});

test("aDigitOnAProtectedPollSendsNothingUntilReturn", async ({ page, profile, guard, browserName }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a keyboard");
  const typed = typedIn("dev-prose");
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
  await typedOnce("dev-prose", typed, "> Hold");
  expect(seen.bodies("POST", "/answer")).toHaveLength(1);
  await takeSelectReports(guard, browserName, 1);
});
