// The steward's question from More to its applied answer (S6.4, S6.9; C3.3,
// C8.5, C11.2), against the fixture fleet: More, which answers nothing; the
// letter sheet, which sends nothing without a letter; Drop's confirmation,
// cancelled; and a letter with its condition, which hera takes, sends to the
// steward, and reads back as applied. And before it, the letter sheet's two
// ways to an answer, each undone inside its hold: its send key, which sends
// one answer with the letter chosen wherever in the sheet the focus is; and
// its Send, which moves the pass on once hera has taken the answer, and
// keeps the sheet, the letter and the condition where hera refuses it. And
// Drop's confirmation as it opens and under the keys, neither of which
// sends or closes anything: Return on it as it opens, and a digit and E
// under it, with the focus given back to the menu's button once it has shut.
//
// The fleet asks its one steward question, dev-1, once, and an answer that
// takes effect closes it for the rest of the run. So this file is named to
// sort last, and the one test whose answer is applied runs in the last
// project alone: every other test of the steward's question undoes what it
// sent. The file's last two tests stand behind that one, in the same
// project, and read what it left: the decision John gave, listed on the
// steward's detail of the Fleet, with no panel for the question that it
// closed (the dashboard's row 11, whose other clauses are
// fleet-detail.spec.ts's); and then the History's row of the question, whose
// `D-n undo` hera takes, holds, and types to the steward (S5.4, C3.4). The
// undo that hera refuses, and the question asked before either, are
// history.spec.ts's. And last, with dev-1 spent, a question that the steward
// asks again for this file (the fleet's `ask`): its letter sheet on the panel
// of the steward's detail (John's J60), sent with a letter and a condition;
// the question is closed by the fleet's own drop when the test ends.
import type { Locator, Page } from "@playwright/test";
import { expect, pairIn, takeLines, test } from "./fixtures";
import { openHistory } from "./support/appPage";
import { ownDevice } from "./support/chat";
import { CONFLICT_LINE, digestOf, underTheTitle } from "./support/digest";
import { readEnv } from "./support/env";
import { askSteward, dropSteward, paneHolds, paneText, typedIn, typedOnce } from "./support/fleet";
import { conductorRow, openFleet } from "./support/fleetPage";
import { resetBreaker, uniqueName } from "./support/gateway";
import {
  ACT_WAIT_MS, alter, dump, HAND_MS, HOLD_S, itemWrites, member, open, openItem, openStream, question, ROW_WAIT_MS, rowOf, takeSelectReports, watch,
  WRITE_ID, WRITE_WAIT_MS,
} from "./support/page";
import type { Watched } from "./support/page";

// The steward's question, which the fleet asks once, and the condition John narrows its letter with.
const STEWARD_QUESTION = "stq:dev-steward:dev-1";
const CONDITION = "only on the fixture lock";
// How long the steward has to take what hera typed into its pane, and to answer it.
const STEWARD_WAIT_MS = 60_000;
// How long the test looks for a request that must not have gone.
const NOTHING_SENT_MS = 2_000;
// hera's receipts for a steward's answer (C11.2): typed to the steward, and applied by it.
const SENT = "Sent \u00B7 the steward applies it at its next turn", APPLIED = "\u2713 Applied";
// How long after an Undo the steward's pane is read again: longer than the hold that was undone.
const AFTER_UNDO_MS = 8_000;
// A test that pairs a device of its own, and answers the steward's question and undoes it more than once.
const OWN_DEVICE_MS = 240_000;
// Every read of a steward's question, whole: the path ends with the item's id, so no write to the item is named.
const STEWARD_READS = "**/v1/items/stq:*";
// The title of the steward's question's asker in the version that hera does not hold.
const EARLIER = "dev-steward (earlier)";
// How long the bar has to say that the item changed, once hera has refused an answer to it.
const CHANGED_WAIT_MS = 10_000;
// The steward, by its conductor's name, and its decision of the question John answered, as its detail lists one (C11.10).
const STEWARD = "dev-steward";
const JOHNS_DECISION = /^D-\d+ \d\d:\d\dZ \u00B7 dev-1 [A-D] \u00B7 by John$/;
// The steward's pane, by its session's title, and what the History's row of the question names its undo (S5.4).
const STEWARD_PANE = "conductor-dev-steward";
const UNDO_NAMED = /^Undo (D-\d+)$/;

// The path of the write `verb` of the steward's question.
function write(verb: string): string {
  return "/v1/items/" + STEWARD_QUESTION + "/" + verb;
}

// The letter `key` of the letter sheet.
function letter(page: Page, key: string): Locator {
  return page.getByTestId("sheet-letter").and(page.locator('[data-key="' + key + '"]'));
}

// The answers of the context's pages to the steward's question so far, each as its letter, its condition and its path.
function sent(seen: Watched): unknown[] {
  return seen.bodies("POST", write("answer")).map((body) => [member(body, "choice"), member(body, "condition"), member(body, "path")]);
}

// The page's Undo of the steward's answer that hera took as the context's `count`th: back on the question, whose
// Reply takes a press again, and hera says that the answer's hold is cancelled.
async function undone(page: Page, seen: Watched, count: number): Promise<void> {
  await expect.poll(() => seen.responses("POST", write("answer")).length, { timeout: WRITE_WAIT_MS }).toBe(count);
  const hold = member(seen.responses("POST", write("answer"))[count - 1]?.json, "hold_id");
  await page.getByTestId("strip-undo").click();
  await expect(page.getByTestId("item")).toHaveAttribute("data-item", STEWARD_QUESTION, { timeout: WRITE_WAIT_MS });
  await expect(page.getByTestId("escape-reply")).toBeEnabled({ timeout: WRITE_WAIT_MS });
  await expect.poll(() => seen.responses("DELETE", "/v1/holds/" + String(hold)), { timeout: WRITE_WAIT_MS })
    .toEqual([{ status: 200, json: expect.objectContaining({ state: "cancelled", target: STEWARD_QUESTION }) }]);
}

// What the page's time log holds of the steward's question as answered: each such record's option key and path.
async function loggedAnswers(page: Page): Promise<unknown[]> {
  const kept: unknown = JSON.parse(await dump(page));
  const records: unknown = member(member(kept, "stores"), "timing");
  return (Array.isArray(records) ? records : []).map((record: unknown) => member(record, "value"))
    .filter((value) => member(value, "item_id") === STEWARD_QUESTION && member(value, "outcome") === "answered")
    .map((value) => ({ key: member(value, "key"), path: member(value, "path") }));
}

// The stream filtered to its polls, so that the pass, which walks the stream under its filter, comes to no chat:
// a chat is drawn by its own screen (ChatScreen: `chat`, `chat-back`), on which these tests could read nothing of
// the question whose answer is undone.
async function onlyPolls(page: Page): Promise<void> {
  await page.getByTestId("filter-open").click();
  await page.locator('[data-testid="filter-kind"][data-kind="poll"]').check();
  await page.getByTestId("filter-done").click();
  await expect(page.getByTestId("filter-bar")).toBeVisible();
}

// In the page: every line the strip reads from now on, in order. hera
// settles an answer it has sent at its next tick, which may follow the send
// at once, so the line of the receipt between is one that a poll may miss.
// The whole page is watched: the pass moves on once hera has taken the
// answer, and the strip is drawn anew where the next screen is a chat's.
async function recordStrip(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const seen: string[] = [];
    Reflect.set(window, "e2eStripLines", seen);
    const note = (): void => {
      const line = document.querySelector('[data-testid="strip-line"]')?.textContent ?? "";
      if (line !== "" && seen.at(-1) !== line) seen.push(line);
    };
    new MutationObserver(note).observe(document.body, { subtree: true, childList: true, characterData: true });
    note();
  });
  return () => page.evaluate(() => {
    const seen: unknown = Reflect.get(window, "e2eStripLines");
    return Array.isArray(seen) ? seen.map(String) : [];
  });
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("theSendKeySendsTheLetterSheetOnceWhereverTheFocusIs", async ({ fresh, guard, browserName }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a keyboard");
  test.setTimeout(OWN_DEVICE_MS);
  // A device of the test's own: hera gives one device five typed operations at once.
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("letters"));
  await openStream(page, HOLD_S);
  await expect(question(page, "dev-steward")).toBeVisible({ timeout: ROW_WAIT_MS });
  await onlyPolls(page);
  const before = paneText("conductor-dev-steward");
  await openItem(page, "dev-steward");
  const sheet = page.getByTestId("sheet"), field = page.getByTestId("sheet-text");
  // Cmd-Return sends a sheet, and Ctrl-Return as it does.
  const sendKey = info.project.name.startsWith("chromium") ? "Control+Enter" : "Meta+Enter";

  // A letter chosen by a click, and the send key at once, the field untouched: one answer, with that letter.
  await page.getByTestId("escape-reply").click();
  await expect(sheet).toHaveAttribute("data-sheet", "condition");
  await letter(page, "A").click();
  await expect(letter(page, "A")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press(sendKey);
  await expect.poll(() => sent(seen)).toEqual([["A", null, "screen"]]);
  await expect(sheet).toHaveCount(0);
  await undone(page, seen, 1);

  // A letter chosen by the keyboard, Return on its button, and the send key with the focus still on that button:
  // one answer, with that letter, and the button is not pressed a second time.
  await page.getByTestId("escape-reply").click();
  await expect(sheet).toHaveAttribute("data-sheet", "condition");
  await letter(page, "B").focus();
  await page.keyboard.press("Enter");
  await expect(letter(page, "B")).toHaveAttribute("aria-pressed", "true");
  await expect(letter(page, "B")).toBeFocused();
  await page.keyboard.press(sendKey);
  await expect.poll(() => sent(seen)).toEqual([["A", null, "screen"], ["B", null, "screen"]]);
  await expect(sheet).toHaveCount(0);
  await undone(page, seen, 2);

  // A letter chosen, its condition typed, and the send key in the condition's field: one answer, with both.
  await page.getByTestId("escape-reply").click();
  await expect(sheet).toHaveAttribute("data-sheet", "condition");
  await letter(page, "A").click();
  await field.fill(CONDITION);
  await field.press(sendKey);
  await expect.poll(() => sent(seen)).toEqual([["A", null, "screen"], ["B", null, "screen"], ["A", CONDITION, "screen"]]);
  await expect(sheet).toHaveCount(0);
  await undone(page, seen, 3);

  // Nothing of the three undone answers reaches the steward's pane, and no answer went beside them.
  await page.waitForTimeout(AFTER_UNDO_MS);
  expect(paneText("conductor-dev-steward")).toBe(before);
  expect(sent(seen)).toHaveLength(3);
  expect(seen.responses("POST", write("answer")).map((answer) => answer.status), "hera took each of the three, and held it").toEqual([202, 202, 202]);
  await takeSelectReports(guard, browserName, 1);
});

test("aLettersSendMovesThePassOnAndARefusedSendKeepsItsSheet", async ({ fresh, guard, browserName }) => {
  test.setTimeout(OWN_DEVICE_MS);
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("send"));
  await openStream(page, HOLD_S);
  const steward = question(page, "dev-steward"), item = page.getByTestId("item"), sheet = page.getByTestId("sheet"), field = page.getByTestId("sheet-text");
  const changed = page.getByTestId("bar-changed");
  await expect(steward).toBeVisible({ timeout: ROW_WAIT_MS });
  await onlyPolls(page);
  const before = paneText("conductor-dev-steward");

  // The question read whole is answered with hera's item under another title, and with the digest that is that
  // version's own. It comes as a change of the item on screen, which John takes: a version that hera does not hold.
  let heras = "", shown = "";
  const end = await alter(page, STEWARD_READS, async (answer) => {
    if (member(member(answer, "item"), "id") !== STEWARD_QUESTION) return answer;
    heras = await digestOf(answer);
    const earlier = await underTheTitle(answer, EARLIER);
    shown = await digestOf(earlier);
    return earlier;
  });
  await open(page, steward, "changed");
  await changed.click();
  await expect(item).toHaveAttribute("data-bar", "options");
  await end();

  // A letter with its condition, sent on it: hera refuses the answer, and the sheet stays as it was, with the
  // letter, the condition and hera's line. The item stays under it, and the time log holds no answer of it.
  await page.getByTestId("escape-reply").click();
  await expect(sheet).toHaveAttribute("data-sheet", "condition");
  await letter(page, "A").click();
  await field.fill(CONDITION);
  await page.getByTestId("sheet-send").click();
  await expect.poll(() => seen.responses("POST", write("answer")), { timeout: WRITE_WAIT_MS })
    .toEqual([{ status: 409, json: expect.objectContaining({ error: expect.objectContaining({ code: "item_changed" }) }) }]);
  // hera counts the refusal toward its breaker: it is reset before the next write of the run.
  resetBreaker();
  expect(seen.bodies("POST", write("answer"))).toEqual([expect.objectContaining({ choice: "A", condition: CONDITION, path: "screen", display_digest: shown })]);
  expect(shown, "the digest of hera's own item").not.toBe(heras);
  await expect(page.getByTestId("sheet-line")).toHaveText("Item changed: look again.");
  await expect(sheet).toHaveAttribute("data-sheet", "condition");
  await expect(letter(page, "A")).toHaveAttribute("aria-pressed", "true");
  await expect(field).toHaveValue(CONDITION);
  await expect(item).toHaveAttribute("data-item", STEWARD_QUESTION);
  expect(await loggedAnswers(page), "a refused Send is no answer of the time log").toEqual([]);

  // The sheet closed, the page shows hera's own version once John takes it, and the same letter and condition are sent on that.
  await page.getByTestId("sheet-cancel").click();
  await expect(sheet).toHaveCount(0);
  await expect(item).toHaveAttribute("data-bar", "changed", { timeout: CHANGED_WAIT_MS });
  await changed.click();
  await expect(item).toHaveAttribute("data-bar", "options");
  await page.getByTestId("escape-reply").click();
  await expect(sheet).toHaveAttribute("data-sheet", "condition");
  await letter(page, "A").click();
  await field.fill(CONDITION);
  await page.getByTestId("sheet-send").click();
  // hera takes it, and holds it: the sheet goes, the pass moves on from the question, and the time log holds the
  // answer with its letter and the screen's path.
  await expect.poll(() => seen.responses("POST", write("answer")).map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([409, 202]);
  expect(seen.bodies("POST", write("answer"))[1]).toEqual(expect.objectContaining({ choice: "A", condition: CONDITION, path: "screen", display_digest: heras }));
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('[data-testid="item"]:not([data-item="' + STEWARD_QUESTION + '"])'), "the pass has moved on from the question").toBeVisible();
  await expect.poll(() => loggedAnswers(page), "the time log's record of the answer").toEqual([{ key: "A", path: "screen" }]);

  // Undone inside its hold: back on the question, and nothing of either answer reaches the steward's pane.
  await undone(page, seen, 2);
  await page.waitForTimeout(AFTER_UNDO_MS);
  expect(paneText("conductor-dev-steward")).toBe(before);
  expect(sent(seen)).toEqual([["A", CONDITION, "screen"], ["A", CONDITION, "screen"]]);
  // hera's 409 is the test's own doing.
  await expect.poll(() => guard.console, "the browser's line for hera's 409").toContain(CONFLICT_LINE);
  expect(takeLines(guard, CONFLICT_LINE)).toBe(1);
  await takeSelectReports(guard, browserName, 1);
});

// Drop's confirmation opens with the focus on Cancel (S6.9; case 14 of the reviews' list, its focus half): Drop is
// chosen from the item's menu, and a Return that follows it, as one held a moment too long would, lands on what has
// the focus in the sheet. It is Cancel's: the sheet closes, and nothing is dropped. Were the page ever to send a
// Drop here, hera is not to receive it, since the fleet asks the steward's question once: the request is cut on its
// way, and is noted all the same, which fails the case.
test("dropsConfirmationOpensOnCancelAndReturnThereDropsNothing", async ({ page, profile }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a keyboard");
  const seen = watch(profile.context);
  await page.route((url) => url.pathname.endsWith("/drop"), (route) => route.abort());
  await openStream(page);
  await openItem(page, "dev-steward");
  const item = page.getByTestId("item"), sheet = page.getByTestId("sheet");
  await expect(item).toHaveAttribute("data-item", STEWARD_QUESTION);
  await page.getByTestId("item-menu").click();
  await page.getByTestId("menu-drop").click();
  await expect(sheet).toHaveAttribute("data-sheet", "drop");
  await expect(page.getByTestId("drop-line")).toHaveText("Confirm: drop dev-1.");
  await expect(page.getByTestId("drop-confirm")).toBeEnabled();
  await expect(page.getByTestId("drop-cancel")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(sheet).toHaveCount(0);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(seen.bodies("POST", write("drop")), "Return on the confirmation as it opened dropped nothing").toEqual([]);
  expect(itemWrites(seen), "and wrote nothing to any item").toEqual([]);
  await expect(item).toHaveAttribute("data-item", STEWARD_QUESTION);
});

// Case 11 of the reviews' list, its Drop half, and the rest of case 14 (S6.9; the design, section 8: under an open
// sheet only Escape reaches the screen behind it). On the steward's question a digit answers with a letter and E
// marks read: with Drop's confirmation open over it neither writes anything, and the confirmation stands. Escape
// closes it and leaves the item, nothing dropped; and the focus is then on the item's More, the control that
// opened the menu Drop was chosen from, since the menu's own entry went with the menu. Were the page ever to write
// to the question here, hera is not to receive it, since the fleet asks the steward's question once: every write
// to it is cut on its way, and is noted all the same, which fails the case. More options is held in the same way
// by the test of this name in states.spec.ts. The item is given a hand's time before its menu is opened: an item
// just drawn refuses its keys for its own wait whatever stands over it, and inside that wait the keys below would
// write nothing with the sheet's rule gone.
test("underMoreOptionsAndUnderDropsConfirmationADigitAndESendNothing", async ({ page, profile }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a keyboard");
  const seen = watch(profile.context);
  await page.route((url) => url.pathname.startsWith("/v1/items/" + STEWARD_QUESTION + "/"), (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
  await openStream(page);
  await openItem(page, "dev-steward");
  const item = page.getByTestId("item"), sheet = page.getByTestId("sheet"), opener = page.getByTestId("item-menu");
  await expect(item).toHaveAttribute("data-item", STEWARD_QUESTION);
  await page.waitForTimeout(HAND_MS);
  await opener.click();
  await page.getByTestId("menu-drop").click();
  await expect(sheet).toHaveAttribute("data-sheet", "drop");
  await expect(page.getByTestId("drop-line")).toHaveText("Confirm: drop dev-1.");
  await expect(page.getByTestId("drop-confirm")).toBeEnabled();
  await expect(page.getByTestId("drop-cancel")).toBeFocused();

  // A digit and E under the confirmation: nothing is written, and the confirmation stands.
  await page.keyboard.press("1");
  await page.keyboard.press("e");
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(itemWrites(seen), "a digit and E under Drop's confirmation wrote nothing").toEqual([]);
  await expect(sheet).toHaveAttribute("data-sheet", "drop");

  // Escape closes the confirmation and leaves the item, and the control that opened the menu has the focus again.
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(item).toHaveAttribute("data-item", STEWARD_QUESTION);
  await expect(item).toHaveAttribute("data-bar", "options");
  await expect(opener).toBeFocused();
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(itemWrites(seen), "and Escape dropped nothing").toEqual([]);
});

test("theStewardsQuestionFromMoreToApplied", async ({ page, profile }, info) => {
  test.skip(info.project.name !== "chromium-desktop", "the last project alone: the steward's question is asked once for each fleet");
  const seen = watch(profile.context);
  await openStream(page);
  await openItem(page, "dev-steward");
  const item = page.getByTestId("item"), line = page.getByTestId("strip-line"), sheet = page.getByTestId("sheet");
  await expect(item).toHaveAttribute("data-item", STEWARD_QUESTION);

  // More answers nothing: hera holds it, then types it to the steward, and the question stays as it stands.
  await page.getByTestId("escape-more").click();
  await expect(line).toHaveText("More \u00B7 dev-1");
  await expect.poll(() => seen.responses("POST", write("more")).map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  await expect.poll(() => paneText("conductor-dev-steward"), { message: "the steward's pane holds the More", timeout: STEWARD_WAIT_MS }).toContain("dev-1 more");
  await expect(item).toHaveAttribute("data-item", STEWARD_QUESTION);

  // Reply opens the letter sheet, whose Send waits for a letter: its button takes no press, and its key sends nothing.
  await page.getByTestId("escape-reply").click();
  await expect(sheet).toHaveAttribute("data-sheet", "condition");
  await expect(page.getByTestId("sheet-send")).toBeDisabled();
  await page.getByTestId("sheet-text").fill(CONDITION);
  await page.getByTestId("sheet-text").press("Control+Enter");
  await page.waitForTimeout(NOTHING_SENT_MS);
  await expect(sheet).toHaveAttribute("data-sheet", "condition");
  expect(seen.bodies("POST", write("answer"))).toEqual([]);
  await page.getByTestId("sheet-cancel").click();
  await expect(sheet).toHaveCount(0);

  // Drop asks first, by the question's own id, and Cancel sends nothing.
  await page.getByTestId("item-menu").click();
  await page.getByTestId("menu-drop").click();
  await expect(page.getByTestId("drop-line")).toHaveText("Confirm: drop dev-1.");
  await page.getByTestId("drop-cancel").click();
  await expect(sheet).toHaveCount(0);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(seen.bodies("POST", write("drop"))).toEqual([]);
  expect(seen.bodies("POST", write("answer"))).toEqual([]);

  // The letter A with its condition: hera takes it, sends it to the steward, and the steward applies it.
  const lines = await recordStrip(page);
  await page.getByTestId("escape-reply").click();
  await page.getByTestId("sheet-letter").and(page.locator('[data-key="A"]')).click();
  await page.getByTestId("sheet-text").fill(CONDITION);
  await page.getByTestId("sheet-send").click();
  await expect.poll(() => seen.responses("POST", write("answer")).map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  expect(seen.bodies("POST", write("answer")).map((body) => [member(body, "choice"), member(body, "condition")])).toEqual([["A", CONDITION]]);
  await expect(sheet).toHaveCount(0);
  await expect.poll(async () => (await lines()).at(-1), { message: "the strip's last line", timeout: STEWARD_WAIT_MS }).toBe(APPLIED);
  const read = await lines();
  expect(read, "the strip read hera's receipt for the send before the one for its outcome").toContain(SENT);
  expect(read.indexOf(SENT)).toBeLessThan(read.indexOf(APPLIED));
  await expect(line).toHaveText(APPLIED);
});

// The dashboard's row 11, its last clause, behind the test above, which gave the decision: the steward wrote it into
// its DECISIONS.md as it applied the answer, and closed its question. The steward's detail is read when it opens and
// every 30 s after, so the decision is awaited for as long as the steward had to answer.
test("row11TheDecisionJohnGaveIsListed", async ({ page }, info) => {
  test.skip(info.project.name !== "chromium-desktop", "the last project alone: it reads the decision that the test before it gave");
  await openFleet(page);
  await conductorRow(page, STEWARD).getByTestId("row-open").click();
  const detail = page.getByTestId("steward-detail");
  await expect(detail).toHaveAttribute("data-steward", STEWARD);
  await expect(detail.getByTestId("steward-decision-line").filter({ hasText: JOHNS_DECISION }).first(), "the decision John gave, among the steward's decisions")
    .toBeVisible({ timeout: STEWARD_WAIT_MS });
  await expect(detail.locator('[data-testid="detail-panel"][data-item="' + STEWARD_QUESTION + '"]'), "the question that the decision closed has no panel")
    .toHaveCount(0, { timeout: STEWARD_WAIT_MS });
});

// The History's `D-n undo`, for real (S5.4, C3.4), behind the test that gave the decision: the History's row of
// the steward's question offers the undo of the decision that the steward made of John's answer, by the number
// the steward gave it, which is read from the row; confirmed, hera takes it and holds it, the strip reads it with
// its Undo, and once the hold has passed hera types it into the steward's pane, once. The fixture steward notes
// an undo and writes nothing, so the decision stays listed, and nothing is asserted of it. A device of the test's
// own, under a hold of its own: the worker's keeps whatever hold the spec before it left.
test("theStewardsDecisionIsUndoneForReal", async ({ fresh }, info) => {
  test.skip(info.project.name !== "chromium-desktop", "the last project alone: it undoes the decision that the answer of the test before it led to");
  test.setTimeout(OWN_DEVICE_MS);
  const { page, seen } = await ownDevice(fresh, HOLD_S);
  await openHistory(page);
  const row = page.locator('[data-testid="history-row"][data-item="' + STEWARD_QUESTION + '"]');
  const undo = row.locator('[data-testid="history-action"][data-action="undo"]');
  await expect(undo, "theStewardsQuestionFromMoreToApplied must run before this test in chromium-desktop").toBeVisible({ timeout: ACT_WAIT_MS });
  const decision = UNDO_NAMED.exec((await undo.textContent()) ?? "")?.[1] ?? "";
  expect(decision, "the decision's number, as the row names its undo").not.toBe("");
  const path = "/v1/decisions/" + STEWARD + "/" + decision + "/undo", typed = typedIn(STEWARD_PANE);

  // The undo asks first, and is sent once John has confirmed it. The row takes a click on its own control only from
  // a pointer that has moved over it, and a pointer's first sight is no move (src/core/stream/stillness.ts).
  await row.hover();
  await undo.click();
  await expect(page.getByTestId("history-confirm-question")).toHaveText("Confirm: undo decision " + decision + ".");
  await page.getByTestId("history-confirm-undo").click();
  await expect(page.getByTestId("strip-line")).toHaveText(decision + " undo \u00B7 " + STEWARD);
  await expect(page.getByTestId("strip-undo")).toBeVisible();
  await expect.poll(() => seen.responses("POST", path).map((answer) => answer.status), { message: "hera took the undo, and holds it", timeout: WRITE_WAIT_MS }).toEqual([202]);
  expect(seen.bodies("POST", path)).toEqual([{ confirmed: true, hold_ms: HOLD_S * 1_000, write_id: expect.stringMatching(WRITE_ID) }]);

  // Once the hold has passed, the steward's pane was typed the undo, and no other line.
  await typedOnce(STEWARD_PANE, typed, "> " + decision + " undo");
  await paneHolds(STEWARD_PANE, decision + " undo");
});

// John's J60 (2026-11-24; the parity pass's Task 24): a steward's letter sheet on the panel of its detail. The
// steward asks again, dev-1 being spent by the tests above (the fleet's `ask`, which is refused while a question
// stands open); on the steward's detail of the Fleet the new question's panel carries its options and its Reply,
// and none of what stays on the item's own screen, More, Chat and Not a question; Reply opens the letter sheet,
// whose Send waits for a letter; a letter with a condition is sent as one answer that holds both, by the path
// `screen`. The fleet closes the question as the test ends, whether or not the steward had applied the letter
// by then. A device of the test's own, under no hold.
test("aStewardsLetterWithAConditionIsSentFromItsDetailsPanel", async ({ fresh }, info) => {
  test.skip(info.project.name !== "chromium-desktop", "the last project alone, behind the tests that spend dev-1: the fleet asks the steward's question again only while none is open");
  test.setTimeout(OWN_DEVICE_MS);
  const id = askSteward();
  try {
    expect(id, "the id the fleet printed for the question it asked").toMatch(/^dev-\d+$/);
    const asked = "stq:" + STEWARD + ":" + id, answer = "/v1/items/" + asked + "/answer";
    const { page, seen } = await ownDevice(fresh, 0);
    await expect(rowOf(page, asked), "the question the steward asked again is in the stream").toBeVisible({ timeout: ROW_WAIT_MS });
    await openFleet(page);
    await conductorRow(page, STEWARD).getByTestId("row-open").click();
    const detail = page.getByTestId("steward-detail"), sheet = page.getByTestId("sheet");
    await expect(detail).toHaveAttribute("data-steward", STEWARD);
    const panel = detail.locator('[data-testid="detail-panel"][data-item="' + asked + '"]'), reply = panel.getByTestId("escape-reply");
    await expect(panel).toHaveAttribute("data-bar", "options", { timeout: ACT_WAIT_MS });
    await expect(panel.getByTestId("option")).toHaveCount(2);
    await expect(reply).toHaveText("Reply (letter, condition)");
    for (const absent of ["escape-more", "escape-chat", "bar-noise", "more-options"]) await expect(panel.getByTestId(absent), absent).toHaveCount(0);

    // Reply opens the letter sheet over the detail, on the question as its panel shows it; its Send waits for a letter.
    await reply.click();
    await expect(sheet).toHaveAttribute("data-sheet", "condition");
    await expect(page.getByTestId("sheet-question")).toHaveText((await panel.getByTestId("panel-question").textContent()) ?? "");
    await expect(page.getByTestId("sheet-send")).toBeDisabled();
    expect(seen.bodies("POST", answer), "opening the sheet answered nothing").toEqual([]);

    // A letter and a condition, sent: one answer, with both.
    await letter(page, "B").click();
    await expect(letter(page, "B")).toHaveAttribute("aria-pressed", "true");
    await page.getByTestId("sheet-text").fill(CONDITION);
    await page.getByTestId("sheet-send").click();
    await expect.poll(() => seen.responses("POST", answer).map((taken) => taken.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    expect(seen.bodies("POST", answer).map((body) => [member(body, "choice"), member(body, "condition"), member(body, "path")])).toEqual([["B", CONDITION, "screen"]]);
    // The sheet has gone, the detail stands, and the panel says where its answer is, or has left with its question.
    await expect(sheet).toHaveCount(0);
    await expect(detail).toHaveAttribute("data-steward", STEWARD);
    await expect.poll(() => panel.evaluateAll((panels) => (panels.length === 0 ? "gone" : panels[0]?.getAttribute("data-bar") ?? "none")),
      { message: "the panel reads its answer's line, or has left", timeout: WRITE_WAIT_MS }).toMatch(/^(?:settled|resolved|gone)$/);
    await page.waitForTimeout(NOTHING_SENT_MS);
    expect(itemWrites(seen), "one Send, one write").toHaveLength(1);
  } finally {
    dropSteward();
  }
});
