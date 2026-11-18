// The runbook's rows for the stream (app/README.md: "Task 40's steps", step
// 1, and the rows of "What fixture mode cannot run" that step 1 owed),
// against the fixture fleet, in both engines: the fixture stream after
// pairing; arrivals held behind the pill while a pointer is down; a row kept
// to read why its item left; the filter's bar; a row's own buttons and its
// menu; the swipe and its guards; and the stream's keys. web/README.md, "The
// W2 runbook rows", names the row each test stands for.
//
// The run has one fleet, which the four projects use one after another, and
// a question that one test answered stays answered. So each test that needs
// a question asks for it first (`openForm`), and ends with its own write
// settled: undone inside its hold, or applied.
import type { Locator, Page } from "@playwright/test";
import { expect, LIVE_WAIT_MS, paced, takeViolations, test } from "./fixtures";
import type { Guard } from "./fixtures";
import { readEnv } from "./support/env";
import { openForm, paneKeys, paneText, scan } from "./support/fleet";
import { setHold, watch } from "./support/page";

// How long one action of a test's page may take: a control that never comes fails its own step, and not the whole test.
const ACT_WAIT_MS = 20_000;
// How long a row has to come or to go after the fleet was asked: a pass by hand is made at once, and the fleet's loop scans every 60 s.
const ROW_WAIT_MS = 90_000;
// The hold of a test that undoes, in seconds, and how long hera has to take a write.
const HOLD_S = 5;
const WRITE_WAIT_MS = 15_000;
// A hand's time between an item's drawing and a key: the page takes a key for a screen once the frame that drew it is painted.
const HAND_MS = 800;
// Where a row's own control is pressed: at its start. Under a pointer that hovers, the row's own buttons lie over
// its far end, and a press at its middle can land on one of them.
const ROW_START = { x: 20, y: 20 };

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

// What dev-menu's pane shows while its menu is open: the menu's last line.
const MENU_OPEN = "Enter to select";

// dev-menu's question answered, in its pane, where it still stands; and the pass that takes its card out of the stream.
async function answerMenuInThePane(): Promise<void> {
  if (paneText("dev-menu").includes(MENU_OPEN)) paneKeys("dev-menu", ["Enter"]);
  await expect.poll(() => paneText("dev-menu"), "dev-menu's pane has left its menu").not.toContain(MENU_OPEN);
  scan();
}

// A pointer down at the middle of `on` and held there: the mouse in the
// desktop projects, and a touch, as dispatched pointer events, in the phone
// projects. The function given back lifts it, away from any control, so that
// the lift presses nothing.
async function holdPointer(page: Page, on: Locator, touch: boolean): Promise<() => Promise<void>> {
  const box = await on.boundingBox();
  if (box === null) throw new Error("what the pointer comes down on is not drawn");
  const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
  if (touch) {
    const finger = { pointerId: 31, pointerType: "touch", isPrimary: true, ...at };
    await on.dispatchEvent("pointerdown", finger);
    return () => page.getByTestId("stream").dispatchEvent("pointerup", finger);
  }
  await page.mouse.move(at.clientX, at.clientY);
  await page.mouse.down();
  return async () => {
    await page.mouse.move(2, 2);
    await page.mouse.up();
  };
}

// In the page: every state of the row of the item `id` from now on, in
// order, each as `<data-swiping>|<data-departing>|<its line>`, and `gone`
// while the list holds no row of it. A kept row fades for 300 ms, which a
// poll may miss.
async function recordRow(page: Page, id: string): Promise<() => Promise<string[]>> {
  await page.evaluate((item) => {
    const seen: string[] = [];
    Reflect.set(window, "e2eRowStates", seen);
    const list = document.querySelector('[data-testid="stream"]');
    if (list === null) throw new Error("the stream is not drawn");
    const note = (): void => {
      const row = [...list.querySelectorAll('[data-testid="row"]')].find((one) => one.getAttribute("data-item") === item);
      const state = row === undefined ? "gone"
        : [row.getAttribute("data-swiping") ?? "", row.getAttribute("data-departing") ?? "", row.querySelector('[data-testid="row-line"]')?.textContent ?? ""].join("|");
      if (seen.at(-1) !== state) seen.push(state);
    };
    new MutationObserver(note).observe(list, { subtree: true, childList: true, attributes: true, characterData: true });
    note();
  }, id);
  return () => page.evaluate(() => {
    const seen: unknown = Reflect.get(window, "e2eRowStates");
    return Array.isArray(seen) ? seen.map(String) : [];
  });
}

// The pointer id of the finger that swipes.
const SWIPE_FINGER = 32;

// A swipe on `row` by one finger, as dispatched pointer events of the type
// `touch`: down at `fromX`, across by `by` CSS pixels in two moves, the first
// of which takes the direction, and held there. The function given back
// lifts the finger where it is.
async function swipe(row: Locator, fromX: number, by: number): Promise<() => Promise<void>> {
  const box = await row.boundingBox();
  if (box === null) throw new Error("the row to swipe is not drawn");
  const finger = { pointerId: SWIPE_FINGER, pointerType: "touch", isPrimary: true, clientY: box.y + box.height / 2 };
  const control = row.getByTestId("row-open");
  await control.dispatchEvent("pointerdown", { ...finger, clientX: fromX });
  await control.dispatchEvent("pointermove", { ...finger, clientX: fromX + 30 * Math.sign(by) });
  await control.dispatchEvent("pointermove", { ...finger, clientX: fromX + by });
  return () => row.dispatchEvent("pointerup", { ...finger, clientX: fromX + by });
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

// The `path` of a request's body, as the page sent it.
function pathOf(body: unknown): unknown {
  return typeof body === "object" && body !== null ? Reflect.get(body, "path") : undefined;
}

function choiceOf(body: unknown): unknown {
  return typeof body === "object" && body !== null ? Reflect.get(body, "choice") : undefined;
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("theFixtureStreamShowsAfterPairing", async ({ page }) => {
  await openStream(page);
  const menu = question(page, "dev-menu"), steward = question(page, "dev-steward");
  // A menu that no test has opened yet, once the one before it has left the stream: its row then shows the dot of an item not opened on this device.
  await answerMenuInThePane();
  await expect(menu).toHaveCount(0, { timeout: ROW_WAIT_MS });
  openForm("dev-menu");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(menu.getByTestId("row-kind")).toHaveText("POLL");
  await expect(menu.getByTestId("row-host")).toContainText("hera");
  await expect(menu).toHaveAttribute("data-run", "blocking");
  await expect(steward).toBeVisible();
  await expect(steward).toHaveAttribute("data-run", "blocking");
  await expect(page.getByTestId("run-blocking")).toHaveText(/^BLOCKING \d+$/);
  await expect(page.getByTestId("stream-title")).toHaveText(/^Inbox \d+/);
  await expect(page.getByTestId("freshness")).toHaveText(/^Live \u00B7 synced/);
  await expect(page).toHaveTitle(/^Inbox \(\d+\)$/);
  // The dot of an item not opened shows until the item is opened, and is gone after Back.
  const id = await menu.getAttribute("data-item");
  await expect(menu.getByTestId("row-dot")).toBeVisible();
  await menu.getByTestId("row-open").click({ position: ROW_START });
  await expect(page.getByTestId("item")).toHaveAttribute("data-item", id ?? "");
  await page.getByTestId("item-back").click();
  await expect(page.getByTestId("item")).toHaveCount(0);
  await expect(menu).toBeVisible();
  await expect(menu).toHaveAttribute("data-item", id ?? "");
  await expect(menu.getByTestId("row-dot")).toHaveCount(0);
});

test("arrivalsWaitBehindThePillWhileAPointerIsDown", async ({ page }, info) => {
  // With dev-menu's question answered, the stream holds no card of it.
  await answerMenuInThePane();
  await openStream(page);
  const menu = question(page, "dev-menu"), pill = page.getByTestId("pill");
  await expect(menu).toHaveCount(0, { timeout: ROW_WAIT_MS });
  const lift = await holdPointer(page, page.getByTestId("run-blocking").or(page.getByTestId("run-rest")).first(), info.project.name.endsWith("-phone"));
  await expect(page.getByTestId("stream")).toHaveAttribute("data-holding", "true");
  openForm("dev-menu");
  await expect(pill).toHaveText("1 new blocking \u2191", { timeout: ROW_WAIT_MS });
  await expect(menu).toHaveCount(0);
  await lift();
  await expect(menu).toBeVisible();
  await expect(pill).toHaveCount(0);
});

test("aQuestionAnsweredInThePaneLeavesWithItsReason", async ({ page, profile }, info) => {
  test.setTimeout(240_000);
  const phone = info.project.name.endsWith("-phone");
  openForm("dev-menu");
  const seen = watch(profile.context);
  await openStream(page);
  const menu = question(page, "dev-menu");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await menu.getAttribute("data-item")) ?? "";
  const states = await recordRow(page, id);
  // A pointer down on the row: the mouse; and on a phone a finger that swipes the row a little way, short of any
  // release that acts, and stays down. That finger lifts on the list, since its row will have gone.
  let lift: () => Promise<void>;
  if (phone) {
    await swipe(menu, 40, 60);
    await expect(menu).toHaveAttribute("data-swiping", "true");
    lift = () => page.getByTestId("stream").dispatchEvent("pointerup", { pointerId: SWIPE_FINGER, pointerType: "touch", isPrimary: true });
  } else {
    lift = await holdPointer(page, menu.getByTestId("row-open"), false);
  }
  paneKeys("dev-menu", ["1", "Enter"]);
  // hera finds the pane answered by itself, within 90 s: by its read of the session, or by the loop's next pass.
  await expect.poll(async () => (await states()).at(-1), { message: "the row of the question answered in the pane goes", timeout: ROW_WAIT_MS + 30_000 }).toBe("gone");
  // The pointer lifts where the row was: a swipe went with its row, and the lift does nothing.
  await lift();
  // The row stayed where it was, reading why its item left as hera said it, then faded, and went; the swipe on it ended as it was kept.
  const all = await states(), [kept, fading] = all.slice(-3);
  expect(all[0], "the row as it stood").toBe("||Which policy should be used for this evaluation?");
  if (phone) expect(all, "the row under the finger's swipe").toContain("true||Which policy should be used for this evaluation?");
  expect(kept, "the kept row reads its item's reason").toMatch(/^\|\|(?:Answered in the pane|Question gone)/);
  expect(fading, "the kept row fades").toBe("|true" + (kept ?? "").slice(1));
  expect(seen.bodies("POST", "/answer"), "nothing was answered from the page").toEqual([]);
});

test("theFilterNamesWhatItHides", async ({ page, guard, browserName }) => {
  await openStream(page);
  const rows = page.getByTestId("row"), title = page.getByTestId("stream-title");
  // The stall of dev-stalled is a notice that no test reads.
  await expect(rows.and(page.locator('[data-kind="notice"]')).first()).toBeVisible({ timeout: ROW_WAIT_MS });
  const all = await rows.count(), titled = (await title.textContent()) ?? "";
  await page.getByTestId("filter-open").click();
  await page.locator('[data-testid="filter-kind"][data-kind="notice"]').check();
  await page.getByTestId("filter-done").click();
  await expect(page.getByTestId("filter-bar")).toHaveText(/^Filtered: NOTICE \u00B7 \d+ hidden \(\d+ blocking\)/);
  await expect(title).toHaveText(titled);
  await expect(rows.and(page.locator(':not([data-kind="notice"])'))).toHaveCount(0);
  expect(await rows.count()).toBeLessThan(all);
  await page.getByTestId("filter-clear").click();
  await expect(page.getByTestId("filter-bar")).toHaveCount(0);
  await expect(rows).toHaveCount(all);
  await takeSelectReports(guard, browserName, 1);
});

test("aRowsButtonsAndMenuWithoutTouch", async ({ page }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a pointer that hovers");
  openForm("dev-menu");
  await openStream(page);
  const menu = question(page, "dev-menu"), buttons = menu.locator(".row-actions"), items = menu.getByTestId("row-menu").getByTestId("menu-item");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  // The row's own buttons are there for a pointer that hovers, and not before it does.
  await page.mouse.move(2, 2);
  await expect(buttons).toHaveCSS("opacity", "0");
  await menu.hover();
  await expect(buttons).toHaveCSS("opacity", "1");
  await expect(buttons).toHaveCSS("pointer-events", "auto");
  expect(await menu.getByTestId("row-action").evaluateAll((all) => all.map((one) => one.getAttribute("data-action")))).toEqual(["answer:1", "answer:2", "read"]);
  // More opens the row's menu.
  await menu.getByTestId("row-more").click();
  await expect(menu.getByTestId("row-menu")).toBeVisible();
  for (const name of ["Open pane", "Not a question", "Copy id"]) await expect(items.filter({ hasText: name })).toHaveCount(1);
  const byMore = await items.allTextContents();
  await page.keyboard.press("Escape");
  await expect(menu.getByTestId("row-menu")).toHaveCount(0);
  // And so does a right click on the row.
  await menu.getByTestId("row-open").click({ button: "right", position: ROW_START });
  await expect(menu.getByTestId("row-menu")).toBeVisible();
  expect(await items.allTextContents()).toEqual(byMore);
  await page.keyboard.press("Escape");
  await expect(menu.getByTestId("row-menu")).toHaveCount(0);
});

test("aSwipeAnswersARoutineRowAndOnlyThat", async ({ page, profile }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: a finger");
  openForm("dev-menu");
  openForm("dev-permission");
  const seen = watch(profile.context);
  await openStream(page, HOLD_S);
  const menu = question(page, "dev-menu"), permission = question(page, "dev-permission"), line = page.getByTestId("strip-line");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(permission).toBeVisible({ timeout: ROW_WAIT_MS });
  const width = (await menu.boundingBox())?.width ?? 0;
  const full = Math.ceil(width * 0.6) + 8;

  // A full swipe on a routine row names what it commits before the finger lifts, and answers when it does.
  let lift = await swipe(menu, 40, full);
  await expect(menu).toHaveAttribute("data-swiping", "true");
  await expect(menu.getByTestId("swipe-label")).toHaveText("1 \u00B7 Strict \u2605");
  expect(seen.bodies("POST", "/answer")).toEqual([]);
  await lift();
  await expect(line).toHaveText("Answered 1 \u00B7 dev-menu");
  await expect.poll(() => seen.bodies("POST", "/answer").map(pathOf)).toEqual(["swipe"]);
  await page.getByTestId("strip-undo").click();
  await expect(menu).toBeVisible({ timeout: WRITE_WAIT_MS });

  // The same swipe on a risky row names nothing and sends nothing: it leaves the one button, Open.
  lift = await swipe(permission, 40, full);
  await expect(permission).toHaveAttribute("data-swiping", "true");
  await expect(permission.getByTestId("swipe-label")).toHaveCount(0);
  await lift();
  await expect(permission.getByTestId("swipe-action")).toHaveText(["Open"]);
  expect(seen.bodies("POST", "/answer")).toHaveLength(1);

  // A swipe to the right that starts 10 CSS pixels from the screen's left edge is the browser's, and moves no row.
  lift = await swipe(menu, 10, full);
  await expect(page.locator('[data-testid="row"][data-swiping]')).toHaveCount(0);
  await expect(page.getByTestId("swipe-label")).toHaveCount(0);
  await lift();
  await expect(menu).toBeVisible();
  expect(seen.bodies("POST", "/answer")).toHaveLength(1);
});

test("theKeysOfTheStream", async ({ page, profile, guard, browserName }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a keyboard");
  openForm("dev-menu");
  openForm("dev-permission");
  const seen = watch(profile.context);
  await openStream(page, HOLD_S);
  const rows = page.getByTestId("row"), selected = page.locator('[data-testid="row"][data-selected="true"]'), item = page.getByTestId("item");
  const menu = question(page, "dev-menu"), permission = question(page, "dev-permission");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(permission).toBeVisible({ timeout: ROW_WAIT_MS });
  const ids = await rows.evaluateAll((all) => all.map((one) => one.getAttribute("data-item") ?? ""));
  // J or K until the row `row` is the selected one.
  const select = async (row: Locator): Promise<void> => {
    const wanted = (await row.getAttribute("data-item")) ?? "";
    for (let presses = 0; presses < ids.length; presses += 1) {
      const now = (await selected.count()) === 0 ? null : await selected.getAttribute("data-item");
      if (now === wanted) return;
      await page.keyboard.press(now !== null && ids.indexOf(now) > ids.indexOf(wanted) ? "k" : "j");
    }
    await expect(row).toHaveAttribute("data-selected", "true");
  };

  // J selects the first row, and the next; K goes back.
  await page.keyboard.press("j");
  await expect(selected).toHaveAttribute("data-item", ids[0] ?? "");
  await page.keyboard.press("j");
  await expect(selected).toHaveAttribute("data-item", ids[1] ?? "");
  await page.keyboard.press("k");
  await expect(selected).toHaveAttribute("data-item", ids[0] ?? "");
  // Return opens the selected row.
  await page.keyboard.press("Enter");
  await expect(item).toHaveAttribute("data-item", ids[0] ?? "");
  await page.waitForTimeout(HAND_MS);
  await page.keyboard.press("Escape");
  await expect(item).toHaveCount(0);

  // On a selected routine row a digit answers, by the keyboard's path.
  await select(menu);
  await page.keyboard.press("2");
  await expect(page.getByTestId("strip-line")).toHaveText("Answered 2 \u00B7 dev-menu");
  await expect.poll(() => seen.bodies("POST", "/answer").map((body) => [choiceOf(body), pathOf(body)])).toEqual([["2", "keyboard"]]);
  await page.getByTestId("strip-undo").click();
  await expect(menu).toBeVisible({ timeout: WRITE_WAIT_MS });

  // On a selected risky row a digit and Y open the item, and send nothing.
  const risky = (await permission.getAttribute("data-item")) ?? "";
  for (const key of ["1", "y"]) {
    await select(permission);
    await page.keyboard.press(key);
    await expect(item).toHaveAttribute("data-item", risky);
    await expect(item.locator("[data-armed]")).toHaveCount(0);
    await page.waitForTimeout(HAND_MS);
    await page.keyboard.press("Escape");
    await expect(item).toHaveCount(0);
  }
  expect(seen.bodies("POST", "/answer")).toHaveLength(1);

  // With a field of the filter focused, J moves nothing.
  await select(menu);
  await page.getByTestId("filter-open").click();
  await page.getByTestId("filter-kind").first().focus();
  await page.keyboard.press("j");
  await expect(selected).toHaveAttribute("data-item", (await menu.getAttribute("data-item")) ?? "");
  await page.getByTestId("filter-done").click();
  await expect(page.getByTestId("filter-sheet")).toHaveCount(0);
  await takeSelectReports(guard, browserName, 1);
});

test("aHeldDigitAnswersOnce", async ({ page, profile }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a keyboard");
  openForm("dev-menu");
  const seen = watch(profile.context);
  await openStream(page, HOLD_S);
  const menu = question(page, "dev-menu");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await menu.getAttribute("data-item")) ?? "";
  await menu.getByTestId("row-open").click({ position: ROW_START });
  await expect(page.getByTestId("item")).toHaveAttribute("data-item", id);
  await page.waitForTimeout(HAND_MS);
  // The key held down: the keyboard repeats it, and one press is one act.
  await page.keyboard.down("2");
  await page.keyboard.down("2");
  await page.keyboard.down("2");
  await page.keyboard.up("2");
  await expect(page.getByTestId("strip-line")).toHaveText("Answered 2 \u00B7 dev-menu");
  await expect.poll(() => seen.responses("POST", "/answer").length, { timeout: WRITE_WAIT_MS }).toBe(1);
  expect(seen.bodies("POST", "/answer").map((body) => [choiceOf(body), pathOf(body)])).toEqual([["2", "keyboard"]]);
  await page.getByTestId("strip-undo").click();
  await expect(page.getByTestId("item")).toHaveAttribute("data-item", id, { timeout: WRITE_WAIT_MS });
  expect(seen.bodies("POST", "/answer")).toHaveLength(1);
});
