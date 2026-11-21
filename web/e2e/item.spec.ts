// The runbook's rows for the item (app/README.md: "Task 40's steps", step 2,
// and what the item's screen owes the design), against the fixture fleet, in
// both engines: an option's tap held, recorded, and seen in the pane; an Undo
// inside the hold, after which nothing reaches the pane; the screen as the
// design draws it, for a menu and for a permission dialog; a notice read and
// the pass taken to its end; a link to an item the page does not hold (D14);
// and the screens that the item's own controls push over it: the session's
// pane, the session's detail and its chat. web/README.md, "The W2 runbook
// rows", names the row each test stands for. And the item's wait (S6.5; the
// design, section 8): for SETTLE_MS after what can be answered on the screen
// changed, its first drawing among them, neither a tap nor a key answers
// (web/README.md, "The waits a spec respects").
//
// The run has one fleet, which the four projects use one after another: the
// steward's question is asked once for each fleet, so no test here lets an
// answer to it go, and a notice that was read stays read, so the test that
// reads one makes its own.
import { expect, LIVE_WAIT_MS, paced, pairIn, takeLines, test } from "./fixtures";
import { carriesNoThenChat } from "./support/chat";
import { digestOf, withItem, ZEROS } from "./support/digest";
import { readEnv } from "./support/env";
import { declare, fleet, openForm, paneHolds, paneText, scan, typedIn, typedOnce } from "./support/fleet";
import { uniqueName } from "./support/gateway";
import {
  alter, backToTheStream, chatNeedsThePane, FRAMES_MS, goOffline, goOnline, HAND_MS, HOLD_S, itemWrites, letPass, live, member, middleOf, open, openItem,
  openStream, option, question, RECORDED_WAIT_MS, ROW_START, ROW_WAIT_MS, rowOf, SETTLE_MS, stopClock, takeCutLines, takeSelectReports, watch,
  WRITE_WAIT_MS,
} from "./support/page";

// How long after an Undo the steward's pane is read again: longer than the hold that was undone.
const AFTER_UNDO_MS = 8_000;
// The page's title while no Positron item, and no session that may be a Positron one, is in front (the design, section 8).
const INBOX_TITLE = /^Inbox(?: \(\d+\))?$/;

// The steward's question, which the fleet asks once.
const STEWARD_QUESTION = "stq:dev-steward:dev-1";
// A tag in form that names no item.
const NO_SUCH_TAG = "0000000000000000";
// The browser's own line in the console for hera's 404, which a tag that names no item is answered with.
const NOT_FOUND_LINE = "Failed to load resource: the server responded with a status of 404 (Not Found)";
// How long a test looks for a request that must not have gone.
const NOTHING_SENT_MS = 1_500;
// A test of the item's wait pairs a profile of its own, whose clock it stops, and waits for the fleet's questions.
const WAIT_TEST_MS = 240_000;
// What a session's pane shows once it has taken option A of the poll that a test declares for it.
const KEPT = "> Keep", LET_GO = "> Let go";
// Every read of a declared question, whole: the path ends with the item's id, so no write to the item is named.
const ASK_READS = "**/v1/items/ask:*";

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("anOptionTapIsHeldThenRecordedAndThePaneMovesOn", async ({ page }) => {
  openForm("dev-menu");
  await openStream(page);
  const id = await openItem(page, "dev-menu");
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
  await openItem(page, "dev-steward");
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
  const carried = await carriesNoThenChat(page);
  const options = page.getByTestId("option");

  await openItem(page, "dev-menu");
  await expect(page.getByTestId("item-header")).toHaveText(/^POLL \u00B7 dev-menu \u00B7 hera \u00B7 /);
  await expect(page.getByTestId("item-status")).toHaveText(/^Waiting at a menu for/);
  await expect(page.getByTestId("panel-question")).toHaveText("Which policy should be used for this evaluation?");
  await expect(page.getByTestId("panel-default")).toHaveText("No deadline. The session waits.");
  await expect(options.first()).toHaveAttribute("data-recommended", "true");
  await expect(page.getByTestId("item-context")).toHaveAttribute("data-format", "pane");
  await expect(page.getByTestId("item-position")).toHaveText(/^\d+ of \d+$/);

  // Under 700 CSS pixels the item's screen is the one pane, and the list is behind it.
  if (info.project.name.endsWith("-phone")) await page.getByTestId("item-back").click();
  await openItem(page, "dev-permission");
  await expect(page.getByTestId("item-header")).toHaveText(/^YES\/NO ! \u00B7 dev-permission \u00B7 hera \u00B7 /);
  await expect(page.getByTestId("panel-command")).toContainText("pytest -q gateway/tests");
  // The refusing option stands first, and Chat is No, then chat; where the router copy takes none (C8.9's
  // `no_then_chat`), Chat is titled by itself and disabled under hera's reason.
  await expect(options.first()).toHaveAttribute("data-key", "3");
  await expect(options.first().locator(".item-option-label")).toHaveText("No");
  if (carried) {
    await expect(page.getByTestId("escape-chat")).toHaveText("Chat (No, then chat)");
    await expect(page.getByTestId("escape-chat")).toBeEnabled();
  } else {
    await chatNeedsThePane(page);
  }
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
    // chat that waits on John. A chat in a pass is drawn by its own screen (ChatScreen: `chat`, `chat-back`), with
    // Next and Done for now, so the pass goes on through it; but this walk goes on by the item's own chevron and
    // reads the item's screen, neither of which a chat's screen draws.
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
  await openItem(page, "dev-menu");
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
  const item = page.getByTestId("item"), paneScreen = page.getByTestId("pane"), detail = page.getByTestId("session-detail");
  const state = (): Promise<unknown> => page.evaluate(() => history.state as unknown);

  // The Pane button pushes the session's pane over the item, and the pane's own way back returns to the item. The
  // pane is read while its screen stands, by this one view of the device, and the screen is left before the test
  // goes on, so that no read of it is left running.
  const id = await openItem(page, "dev-menu");
  await page.getByTestId("item-pane").click();
  await expect(paneScreen).toBeVisible();
  const pane = await state();
  expect(pane).toEqual({ v: 1, item_id: id, session_id: expect.stringMatching(/^[0-9a-f]{8}-\d+$/), view: "pane" });
  const session = String(member(pane, "session_id"));
  await expect(paneScreen).toHaveAttribute("data-session", session);
  // The pane's screen is titled `Positron item` until the fleet has said that its session is none (the design,
  // section 8). An open pane reads the fleet, so with dev-menu's pane on top the title comes to read the Inbox's
  // count again, and stays so no longer than that read takes.
  await expect(page).toHaveTitle(INBOX_TITLE, { timeout: LIVE_WAIT_MS });
  await page.getByTestId("pane-back").click();
  await expect(paneScreen).toHaveCount(0);
  await expect(item).toHaveAttribute("data-item", id);

  // The asker's title pushes its session's detail over the item.
  await page.getByTestId("item-asker").click();
  await expect(detail).toHaveAttribute("data-session", session);
  expect(await state()).toEqual({ v: 1, session_id: session, view: "session" });
  await page.getByTestId("detail-back").click();
  await expect(detail).toHaveCount(0);
  await expect(item).toHaveAttribute("data-item", id);

  // Chat with the session, from the menu of the steward's item, opens the session's chat, an item of its own, on the
  // chat's own screen, which is drawn once hera has opened the chat.
  if (info.project.name.endsWith("-phone")) await page.getByTestId("item-back").click();
  await openItem(page, "dev-steward");
  await page.getByTestId("item-menu").click();
  await page.getByTestId("menu-chat").click();
  await expect(page.getByTestId("chat")).toHaveAttribute("data-item", /^chat:[0-9a-f]{8}-\d+$/, { timeout: WRITE_WAIT_MS });
  await expect(page).toHaveURL(/\/item\/[0-9a-f]{16}$/);
  expect(await state()).toEqual({ v: 1, item_id: expect.stringMatching(/^chat:[0-9a-f]{8}-\d+$/), from: "item" });
});

test("anItemJustDrawnTakesNoTapUntilItsWaitIsOver", async ({ fresh, guard, browserName }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: a finger");
  test.setTimeout(WAIT_TEST_MS);
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  openForm("dev-permission");
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("wait"));
  const typed = typedIn("dev-prose");
  // A protected poll of the test's own beside the permission dialog: the two risky or protected questions of the stream.
  const asked = "ask:" + declare("dev-prose", ["--ask", "Keep the fixture taps waiting?", "--option", "A|Keep", "--option", "B|Let go", "--protected", "--blocking"]);
  scan();
  await openStream(page);
  const permission = question(page, "dev-permission"), item = page.getByTestId("item"), options = page.getByTestId("option"), rows = page.getByTestId("row");
  await expect(permission).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(rowOf(page, asked)).toBeVisible({ timeout: ROW_WAIT_MS });
  const dialog = (await permission.getAttribute("data-item")) ?? "";
  // The pass walks the stream under its filter, here those two questions alone, whichever stands first: the item
  // it moves on to from the one is the other.
  await page.getByTestId("filter-open").click();
  await page.locator('[data-testid="filter-kind"][data-kind="poll"]').check();
  await page.locator('[data-testid="filter-kind"][data-kind="yesno"]').check();
  await page.getByTestId("filter-risky").check();
  await page.getByTestId("filter-done").click();
  await expect(rows).toHaveCount(2);
  const [first = "", second = ""] = await rows.evaluateAll((all) => all.map((one) => one.getAttribute("data-item") ?? ""));
  expect([first, second].sort(), "the two questions under the filter").toEqual([asked, dialog].sort());
  // The option a tap answers each with: the dialog's Yes, and the poll's second.
  const key = (of: string): string => (of === dialog ? "1" : "B");
  const write = (of: string): string => "/v1/items/" + of + "/answer";
  // The options of the item on screen, each drawn waiting: disabled, and saying that it is busy.
  const wait = async (): Promise<void> => {
    await expect(options).toHaveCount(2);
    for (const one of await options.all()) {
      await expect(one).toBeDisabled();
      await expect(one).toHaveAttribute("aria-busy", "true");
    }
  };

  // The page's clock stands from here on: SETTLE_MS begin with an item's drawing, and none of them passes unasked.
  await stopClock(page);
  // The item's first drawing, as after a tap on its row: its options wait, and a tap at once on one, as the second
  // of a double tap that lands there, sends nothing.
  await rowOf(page, first).getByTestId("row-open").click({ position: ROW_START });
  await letPass(page, FRAMES_MS);
  await expect(item).toHaveAttribute("data-item", first);
  await wait();
  let at = await middleOf(option(page, key(first)));
  await page.touchscreen.tap(at.x, at.y);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(itemWrites(seen), "a tap inside the wait of the item's first drawing").toEqual([]);
  await expect(item).toHaveAttribute("data-item", first);
  // Once the wait has had its time, one tap answers.
  await letPass(page, SETTLE_MS);
  await expect(option(page, key(first))).toBeEnabled();
  await option(page, key(first)).tap();
  await expect.poll(() => itemWrites(seen)).toEqual([write(first)]);
  expect(seen.bodies("POST", write(first))).toEqual([expect.objectContaining({ choice: key(first), path: "screen" })]);

  // The pass moved on to the other question, whose options wait in their turn: a tap where one stands, aimed at
  // the item before, answers nothing; and one tap answers once the wait has had its time.
  await letPass(page, FRAMES_MS);
  await expect(item).toHaveAttribute("data-item", second);
  await wait();
  at = await middleOf(option(page, key(second)));
  await page.touchscreen.tap(at.x, at.y);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(itemWrites(seen), "a tap inside the wait of the item the pass moved on to").toEqual([write(first)]);
  await expect(item).toHaveAttribute("data-item", second);
  await letPass(page, SETTLE_MS);
  await expect(option(page, key(second))).toBeEnabled();
  await option(page, key(second)).tap();
  await expect.poll(() => itemWrites(seen)).toEqual([write(first), write(second)]);
  expect(seen.bodies("POST", write(second))).toEqual([expect.objectContaining({ choice: key(second), path: "screen" })]);
  await expect.poll(() => seen.responses("POST", "/answer").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202, 202]);

  // Each session takes its one answer in its pane.
  await page.clock.resume();
  await paneHolds("dev-permission", "The fixture tests pass.");
  await typedOnce("dev-prose", typed, LET_GO);
  expect(itemWrites(seen)).toHaveLength(2);
  await takeSelectReports(guard, browserName, 1);
});

test("aKeyAtOnceAfterTheScreenChangedAnswersNothing", async ({ fresh, guard, browserName }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a keyboard");
  test.setTimeout(WAIT_TEST_MS);
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  openForm("dev-menu");
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("keys"));
  const typed = typedIn("dev-prose");
  // A routine poll of the test's own, for the version that is shown anew.
  const asked = "ask:" + declare("dev-prose", ["--ask", "Keep the fixture pass waiting?", "--option", "A|Keep", "--option", "B|Let go", "--blocking"]);
  scan();
  await openStream(page);
  const item = page.getByTestId("item"), menu = question(page, "dev-menu"), steward = question(page, "dev-steward"), poll = rowOf(page, asked);
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(poll).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(steward).toBeVisible();
  const id = (await menu.getAttribute("data-item")) ?? "";
  const write = (of: string): string => "/v1/items/" + of + "/answer";
  // The pass walks the stream under its filter, here its polls that are not risky: the declared one, dev-menu's and
  // the steward's question, which no key of this test answers.
  await page.getByTestId("filter-open").click();
  await page.locator('[data-testid="filter-kind"][data-kind="poll"]').check();
  await page.getByTestId("filter-done").click();
  await expect(page.getByTestId("row")).toHaveCount(3);
  // The declared poll's item, read whole, is served with a digest that is not its own: it comes as a change of the item on screen.
  const differs = "C5.1: display digest differs: " + asked;
  const end = await alter(page, ASK_READS, (answer) => (member(member(answer, "item"), "id") === asked ? withItem(answer, { display_digest: ZEROS }) : answer));

  // The page's clock stands from here on: SETTLE_MS begin when what can be answered changes, and none of them passes unasked.
  await stopClock(page);
  await poll.getByTestId("row-open").click({ position: ROW_START });
  await letPass(page, FRAMES_MS);
  await expect(item).toHaveAttribute("data-item", asked);
  await expect(item).toHaveAttribute("data-bar", "changed");
  await expect.poll(() => guard.violations, "the page's line for a served digest that is not its own").toContain(differs);
  await letPass(page, SETTLE_MS);
  // Show new version puts another version on screen, whose options wait. The page's frames pass and nothing more
  // of its clock: a digit is the screen's to take, and the item's wait refuses it.
  await page.getByTestId("bar-changed").click();
  await letPass(page, FRAMES_MS);
  await expect(item).toHaveAttribute("data-bar", "options");
  await expect(option(page, "A")).toHaveAttribute("aria-busy", "true");
  await page.keyboard.press("1");
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(itemWrites(seen), "a digit inside the wait of the version just shown").toEqual([]);
  await expect(item).toHaveAttribute("data-item", asked);
  // Once the wait has had its time, the same digit answers the version on screen, and hera takes it.
  await letPass(page, SETTLE_MS);
  await expect(option(page, "A")).toBeEnabled();
  await page.keyboard.press("1");
  await expect.poll(() => seen.responses("POST", write(asked)).map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  expect(seen.bodies("POST", write(asked))).toEqual([
    expect.objectContaining({ choice: "A", path: "keyboard", display_digest: await digestOf(seen.responses("GET", "/v1/items/" + asked).at(-1)?.json) }),
  ]);
  await end();

  // From the steward's question J skips to the one poll the pass has left, dev-menu's, whose options wait: a digit
  // at once answers nothing, and the same digit answers once the wait has had its time, by the keyboard's path.
  await backToTheStream(page);
  await steward.getByTestId("row-open").click({ position: ROW_START });
  await letPass(page, FRAMES_MS);
  await expect(item).toHaveAttribute("data-item", STEWARD_QUESTION);
  await letPass(page, SETTLE_MS);
  await page.keyboard.press("j");
  await letPass(page, FRAMES_MS);
  await expect(item).toHaveAttribute("data-item", id);
  await expect(option(page, "2")).toHaveAttribute("aria-busy", "true");
  await page.keyboard.press("2");
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(itemWrites(seen), "a digit inside the wait of the item J moved to").toEqual([write(asked)]);
  await expect(item).toHaveAttribute("data-item", id);
  await letPass(page, SETTLE_MS);
  await expect(option(page, "2")).toBeEnabled();
  await page.keyboard.press("2");
  await expect.poll(() => itemWrites(seen)).toEqual([write(asked), write(id)]);
  expect(seen.bodies("POST", write(id))).toEqual([expect.objectContaining({ choice: "2", path: "keyboard" })]);
  await expect.poll(() => seen.responses("POST", "/answer").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202, 202]);

  // Each session takes its one answer in its pane.
  await page.clock.resume();
  await paneHolds("dev-menu", "Using Permissive for the evaluation.");
  await typedOnce("dev-prose", typed, KEPT);
  expect(itemWrites(seen)).toHaveLength(2);
  // The line is the test's own doing, once for each read of the item that it changed.
  guard.violations.splice(0, guard.violations.length, ...guard.violations.filter((line) => line !== differs));
  expect(takeLines(guard, differs)).toBeGreaterThan(0);
  await takeSelectReports(guard, browserName, 1);
});
