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
// (web/README.md, "The waits a spec respects"). And the item's menu, which a
// hidden page and a pane pushed over the item shut for good (case 49 of the
// reviews' list, by the parity pass's Task 31). And, by its Task 32, what
// case 24 still owed, a phone's literal double tap on a row low in the list,
// whose second tap lands where an option of the item's screen stands; and
// case 39, the strip's Undo pressed while the list's filter stands open
// beside the item, which brings the pass back to the item. And, on a phone,
// that no line which comes and goes over the item moves an option under a
// finger: the passing notice, and the freshness line as its words grow past
// one line (W7's Task 17).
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
  ACT_WAIT_MS, alter, backToTheStream, chatNeedsThePane, FRAMES_MS, goOffline, goOnline, HAND_MS, HOLD_S, itemWrites, letPass, live, longStream, member, middleOf,
  noticeSaid, open, openItem, openStream, option, question, RECORDED_WAIT_MS, ROW_START, ROW_WAIT_MS, rowOf, SETTLE_MS, setVisibility, standInClipboard, stopClock,
  takeCutLines, takeSelectReports, watch, WRITE_WAIT_MS,
} from "./support/page";
import { movedSince, outsideTheWindow, refuse, SCANNER_SILENT, standsAtRest, STILL_PX, unheardFreshness, whatStands } from "./support/parity";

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
// How tall a window is in which the item's panel stands with the context behind its button: a pixel under the
// client's own measure of a short window (src/ui/item/ItemScreen.tsx).
const SHORT_WINDOW_PX = 479;
// hera's refusal of a Chat it cannot open, by its code and its line (C11), and the browser's own line in the console for that status
// as a test's route answers with it, whose words for 422 are Playwright's and not hera's server's.
const CHAT_REFUSED = { status: 422, code: "chat_unavailable", line: "Chat with this session in the pane for now." };
const UNPROCESSABLE_LINE = "Failed to load resource: the server responded with a status of 422 (Unprocessable Entity)";
// How long the page's passing notice has to go: it stands for 2 s, and the session takes it away at its next tick, a second apart.
const NOTICE_GONE_MS = 8_000;
// How many notices a test joins to its page's syncs, so that the list is longer than its scroller (support/page.ts, longStream).
const LONG_ROWS = 30;
// How long hera has to say a question just declared a second time: its item comes at one revision and goes to the
// next within seconds, in the runs seen within some ten of the declaration.
const SECOND_WORD_MS = 12_000;
// How far apart the two taps of a double tap are, of the page's clock: half the item's wait, and well inside the
// interval within which a system takes two taps for one double tap.
const DOUBLE_TAP_MS = 150;
// How much of the row and of an option a tap has around it, in CSS pixels, so that it is no tap on an edge of either.
const INSIDE_PX = 8;
// Every option of the item's screen; and its panel, which with the context behind is the pane's scroller.
const OPTIONS = '[data-testid="option"]';
const PANEL = '[data-testid="panel"]';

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
  // And the pane's heading names its session beside `Pane` (J63), by that same read.
  await expect(page.getByTestId("pane-title")).toHaveText("Pane dev-menu");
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

// John's J62 (2026-11-24; the parity pass's Task 49): Copy id of an item's menu says what became of the copy on the
// page's notice, `Copied` in the success tone after a copy the browser took and `Could not copy.` as a warning after
// one it refused, each for the passing line's 2 s, and writes nothing to hera. The clipboard is the test's own
// stand-in, which takes the first copy and refuses the second as a browser refuses one; what the notice said is
// recorded from before the first press, so that a word of 2 s is read whatever the machine's load.
test("copyIdOnAnItemSaysCopiedOnTheNoticeAndCouldNotCopyWhereTheBrowserRefuses", async ({ page, profile }) => {
  openForm("dev-menu");
  await openStream(page);
  const id = await openItem(page, "dev-menu");
  const seen = watch(profile.context);
  const taken = await standInClipboard(page, true), said = await noticeSaid(page);
  const copy = page.getByTestId("menu-copy");
  await page.getByTestId("item-menu").click();
  await copy.click();
  await expect(copy, "the menu is shut").toHaveCount(0);
  await expect.poll(taken, "what Copy id put on the clipboard").toEqual([id]);
  const once: [string, string][] = [["", "neutral"], ["Copied", "success"], ["", "neutral"]];
  await expect.poll(said, { message: "what the notice said, from before the press", timeout: ACT_WAIT_MS }).toEqual(once);

  // A copy the browser refuses: the same press says so, as a warning, and that word goes as the first did.
  const refused = await standInClipboard(page, false);
  await page.getByTestId("item-menu").click();
  await copy.click();
  await expect(copy, "the menu is shut").toHaveCount(0);
  await expect.poll(refused, "what Copy id handed the clipboard that refused it").toEqual([id]);
  await expect.poll(said, { message: "what the notice went on to say", timeout: ACT_WAIT_MS }).toEqual([...once, ["Could not copy.", "warning"], ["", "neutral"]]);
  await expect(page.getByTestId("item")).toHaveAttribute("data-item", id);
  expect(itemWrites(seen), "nothing was written to any item").toEqual([]);
});

// Case 49 of the reviews' list (`drawn` of src/core/item/over.ts: the menu is its item's, and goes under a cover as
// a sheet does), on dev-menu's question. The item's menu is open, its entry with the focus, and the page is
// hidden: shown again, no menu is open, and a digit answers the item. And the menu is open again, and the session's
// pane is pushed over the item and left again by the keyboard alone, Return on the bar's Pane and Escape: back from
// the pane no menu is open, and a digit answers. A press anywhere outside an open menu shuts it, the pane's own
// Back among them, so no pointer is pressed between the menu's opening and the item's return. A menu left in the
// record would be drawn again when its item is, and under it no key but Escape reaches the item. Each answer is
// undone inside its hold, and nothing of either reaches the pane. The device is the test's own, since it answers and
// undoes twice and reads its items anew each time (web/README.md, "hera paces a device").
test("anItemsMenuIsShutByAHiddenPageAndByAPaneAndADigitThenAnswers", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a keyboard");
  openForm("dev-menu");
  const before = paneText("dev-menu");
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("menu"));
  await openStream(page, HOLD_S);
  const id = await openItem(page, "dev-menu");
  const item = page.getByTestId("item"), more = page.getByTestId("item-menu"), entry = page.getByTestId("menu-copy"), paneScreen = page.getByTestId("pane");
  const cover = page.getByTestId("cover"), undo = page.getByTestId("strip-undo");
  const answers = (): unknown[] => seen.bodies("POST", "/answer").map((body) => [member(body, "choice"), member(body, "path")]);
  // The item's menu opened by its button: its entry that starts no write has the focus.
  const openMenu = async (): Promise<void> => {
    await page.waitForTimeout(HAND_MS);
    await more.click();
    await expect(more).toHaveAttribute("aria-expanded", "true");
    await expect(entry).toBeFocused();
  };
  // No menu is open over the item, and the digit `key` answers it by the keyboard's path: `sent` are the answers
  // of the test so far, this one last. The answer is undone inside its hold.
  const noMenuAndTheDigitAnswers = async (key: string, sent: readonly string[]): Promise<void> => {
    await expect(item).toHaveAttribute("data-item", id);
    await expect(more, "no menu is open").toHaveAttribute("aria-expanded", "false");
    await expect(entry).toHaveCount(0);
    await expect(option(page, key)).toBeEnabled({ timeout: WRITE_WAIT_MS });
    await page.waitForTimeout(HAND_MS);
    await page.keyboard.press(key);
    await expect(page.getByTestId("strip-line")).toHaveText("Answered " + key + " \u00B7 dev-menu");
    await expect.poll(answers).toEqual(sent.map((one) => [one, "keyboard"]));
    await expect.poll(() => seen.responses("POST", "/answer").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual(sent.map(() => 202));
    await undo.click();
    await expect(item).toHaveAttribute("data-item", id, { timeout: WRITE_WAIT_MS });
    await expect(undo).toHaveCount(0, { timeout: WRITE_WAIT_MS });
    await expect(option(page, key)).toBeEnabled({ timeout: WRITE_WAIT_MS });
  };

  // The page hidden under the open menu, and shown again.
  await openMenu();
  await setVisibility(page, "hidden");
  await expect(cover).toBeVisible();
  await setVisibility(page, "visible");
  await expect(cover).toBeHidden();
  await live(page);
  await noMenuAndTheDigitAnswers("1", ["1"]);

  // The pane pushed over the item under the open menu, and left again, by the keyboard.
  await openMenu();
  await page.getByTestId("item-pane").focus();
  await page.keyboard.press("Enter");
  await expect(paneScreen).toBeVisible();
  await expect(item, "the pane stands in the item's place").toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(paneScreen).toHaveCount(0);
  await noMenuAndTheDigitAnswers("2", ["1", "2"]);

  // Two keys, two answers, each undone: nothing of either reaches the pane, whose menu stands as it stood.
  expect(itemWrites(seen), "the writes to any item").toHaveLength(2);
  await page.waitForTimeout(AFTER_UNDO_MS);
  expect(paneText("dev-menu")).toBe(before);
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

// What case 24 of the reviews' list still owed: the literal double tap (S6.5; the design, section 8: `SETTLE_MS`
// of src/core/settle.ts). In one column the item's screen stands in the list's place, its options at the foot of
// the pane, where a row low in the list stood a moment before: the second tap of a double tap on such a row lands
// on an option of the item that the first tap opened. A long list, and a routine poll of the test's own in it,
// whose two options stand side by side at the foot of its screen: the screen is opened once, to read where they
// stand, and left; the list is then scrolled until the poll's row stands where one of them stood, and the point of
// the taps is inside both. Under the page's stopped clock the row is tapped there, and 150 ms of that clock later,
// inside the item's wait, the same point is tapped again: the item's screen stands by then, the option stands
// under the tap, and nothing is written. Once the wait has had its time one tap there answers, by the screen's
// path, and the poll's session takes it.
test("aDoubleTapOnALowRowAnswersNothing", async ({ fresh }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: a finger, and the item's screen in the list's place");
  test.setTimeout(WAIT_TEST_MS);
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("double"));
  const end = await longStream(page, LONG_ROWS);
  try {
    const typed = typedIn("dev-prose");
    const asked = "ask:" + declare("dev-prose", ["--ask", "Keep the fixture taps apart?", "--option", "A|Keep", "--option", "B|Let go"]);
    scan();
    await openStream(page);
    const rows = page.getByTestId("row"), row = rowOf(page, asked), item = page.getByTestId("item"), options = page.getByTestId("option");
    const write = "/v1/items/" + asked + "/answer";
    await expect.poll(() => rows.count(), { message: "the rows of the long list", timeout: ROW_WAIT_MS }).toBeGreaterThanOrEqual(LONG_ROWS);
    await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
    // hera says a question just declared at one revision and then at the next, seconds later: the item is left until hera has said both.
    await page.waitForTimeout(SECOND_WORD_MS);

    // Where the options of the poll's screen stand: the screen opened once, and left.
    await open(page, row);
    await expect(options).toHaveCount(2);
    const stand = await options.evaluateAll((all) => all.map((one) => {
      const box = one.getBoundingClientRect();
      return { key: one.getAttribute("data-key") ?? "", left: box.left, right: box.right, top: box.top, bottom: box.bottom };
    }));
    await backToTheStream(page);
    await expect(row).toBeVisible();
    // The list is scrolled until the middle of the poll's row stands at the middle of an option's place, or as near
    // to it as the list goes; and the tap is aimed at the middle of what the row and that place share.
    let aim: { key: string; x: number; y: number } | null = null;
    const placed: unknown[] = [];
    for (const one of stand) {
      const now = await row.evaluate((element, middle) => {
        const scroller = element.closest(".scroll");
        if (scroller === null) throw new Error("the list has no scroller");
        const box = element.getBoundingClientRect();
        scroller.scrollTop += (box.top + box.bottom) / 2 - middle;
        const stands = element.getBoundingClientRect();
        return { top: stands.top, bottom: stands.bottom };
      }, (one.top + one.bottom) / 2);
      placed.push(now);
      const top = Math.max(now.top, one.top), bottom = Math.min(now.bottom, one.bottom);
      if (bottom - top < 2 * INSIDE_PX) continue;
      aim = { key: one.key, x: (one.left + one.right) / 2, y: (top + bottom) / 2 };
      break;
    }
    const said = "of " + JSON.stringify({ stand, placed });
    if (aim === null) throw new Error("no option of the item's screen stands where a row of the list can be brought, " + said);
    const point = { x: aim.x, y: aim.y }, key = aim.key;
    // What stands at the point of the taps: the row of an item of the list, by its id, or an option of the item's
    // screen, by its key with whether it is disabled and what `aria-busy` says; null for neither.
    const under = (): Promise<{ row: string | null } | { option: string | null; disabled: boolean; busy: string | null } | null> => page.evaluate((at) => {
      const hit = document.elementFromPoint(at.x, at.y);
      const answer = hit?.closest('[data-testid="option"]') ?? null, listed = hit?.closest('[data-testid="row"]') ?? null;
      if (answer !== null) return { option: answer.getAttribute("data-key"), disabled: answer instanceof HTMLButtonElement && answer.disabled, busy: answer.getAttribute("aria-busy") };
      return listed === null ? null : { row: listed.getAttribute("data-item") };
    }, point);
    expect(await under(), "the poll's row stands under the first tap, " + said).toEqual({ row: asked });

    // The page's clock stands from here on. The first tap opens the row; 150 ms of the page's clock later the
    // item's screen stands in the list's place, inside its wait, with an option where the row stood.
    await stopClock(page);
    await page.touchscreen.tap(point.x, point.y);
    await letPass(page, DOUBLE_TAP_MS);
    await expect(item).toHaveAttribute("data-item", asked);
    expect(await under(), "an option stands under the second tap, " + said).toEqual(expect.objectContaining({ option: key }));
    // The second tap, at the same point: nothing is written, the item stays, and its option is drawn waiting still.
    await page.touchscreen.tap(point.x, point.y);
    await page.waitForTimeout(NOTHING_SENT_MS);
    expect(itemWrites(seen), "the second tap of a double tap, where an option stands").toEqual([]);
    await expect(item).toHaveAttribute("data-item", asked);
    expect(await under(), "the option under the taps, inside the item's wait").toEqual({ option: key, disabled: true, busy: "true" });

    // Once the wait has had its time, one tap at that point answers, by the screen's path.
    await letPass(page, SETTLE_MS);
    await expect(option(page, key)).toBeEnabled();
    await page.touchscreen.tap(point.x, point.y);
    await expect.poll(() => itemWrites(seen)).toEqual([write]);
    expect(seen.bodies("POST", write)).toEqual([expect.objectContaining({ choice: key, path: "screen" })]);
    await expect.poll(() => seen.responses("POST", write).map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    // The poll's session takes its one answer in its pane.
    await page.clock.resume();
    await typedOnce("dev-prose", typed, key === "A" ? KEPT : LET_GO);
    expect(itemWrites(seen)).toHaveLength(1);
  } finally {
    await end();
  }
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

// Case 39 of the reviews' list (S6.6; `undoTaker` of src/ui/keys.ts). From 700 the list stands beside the item,
// and while its filter is open the list is in front for the keys; the strip's Undo is no key, and stays the item's
// screen's, whose undo brings the pass back to the item of the write. dev-menu's question is answered on its
// screen, under a hold of 5 s, and the pass moves on; the list's filter is opened, a panel of the list's own; and
// the strip's Undo is pressed. Twice: by Return on the button, the focus put on it with no pointer pressed, so that
// the panel stands open at the press and after it; and by a click, whose pointer coming down outside the panel
// shuts it. Each time the item is back on screen with its options, and hera has cancelled the hold. Nothing of
// either answer reaches the pane.
test("theStripsUndoBringsTheItemBackWhileTheFilterIsOpen", async ({ page, profile, guard, browserName }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: the list beside the item, its filter a panel of the list's own");
  openForm("dev-menu");
  const before = paneText("dev-menu");
  const seen = watch(profile.context);
  await openStream(page, HOLD_S);
  const id = await openItem(page, "dev-menu");
  const item = page.getByTestId("item"), line = page.getByTestId("strip-line"), undo = page.getByTestId("strip-undo"), panel = page.getByTestId("filter-sheet");
  const answers = (): { status: number; json: unknown }[] => seen.responses("POST", "/v1/items/" + id + "/answer");
  // The question answered with its first option, the `count`th answer of the test: the pass has moved on, hera
  // holds the answer, and the list's filter stands open beside the item, the focus in it. The id of the hold.
  const answeredUnderTheFilter = async (count: number): Promise<string> => {
    await expect(option(page, "1")).toBeEnabled({ timeout: WRITE_WAIT_MS });
    await option(page, "1").click();
    await expect(line).toHaveText("Answered 1 \u00B7 dev-menu");
    await expect(item, "the pass has moved on").not.toHaveAttribute("data-item", id);
    await expect.poll(() => answers().map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual(Array.from({ length: count }, () => 202));
    await page.getByTestId("filter-open").click();
    await expect(panel).toBeVisible();
    await expect(page.locator("dialog[open]"), "from 700 the filter is a panel, and no modal sheet").toHaveCount(0);
    await expect(page.getByTestId("filter-kind").first(), "the panel takes the focus as it opens").toBeFocused();
    return String(member(answers()[count - 1]?.json, "hold_id"));
  };
  // The item of the write is back on screen with its options, and hera has cancelled the hold `hold`.
  const back = async (hold: string): Promise<void> => {
    await expect(item, "the pass is back on the item of the write").toHaveAttribute("data-item", id, { timeout: WRITE_WAIT_MS });
    await expect(option(page, "1")).toBeEnabled({ timeout: WRITE_WAIT_MS });
    await expect.poll(() => seen.responses("DELETE", "/v1/holds/" + hold), { timeout: WRITE_WAIT_MS })
      .toEqual([{ status: 200, json: expect.objectContaining({ state: "cancelled", target: id }) }]);
  };

  // Return on the strip's Undo, the focus put there with no pointer pressed: the panel stands at the press, and after it.
  let hold = await answeredUnderTheFilter(1);
  await undo.focus();
  await expect(undo).toBeFocused();
  await expect(panel, "the filter stands open as Undo is pressed").toBeVisible();
  await page.keyboard.press("Enter");
  await back(hold);
  await expect(panel, "the filter stands open still").toBeVisible();
  await page.getByTestId("filter-done").click();
  await expect(panel).toHaveCount(0);

  // A click on the strip's Undo: the pointer that comes down outside the panel shuts it, and the Undo is the item's all the same.
  hold = await answeredUnderTheFilter(2);
  await undo.click();
  await back(hold);
  await expect(panel).toHaveCount(0);

  // Two answers, each undone inside its hold: nothing of either reaches the pane, whose menu stands as it stood.
  expect(itemWrites(seen), "the writes to any item").toHaveLength(2);
  await page.waitForTimeout(AFTER_UNDO_MS);
  expect(paneText("dev-menu")).toBe(before);
  await takeSelectReports(guard, browserName, 2);
});

// Under 700 no line that comes and goes over an item moves an option (W7's Task 17; the design, section 8: no
// control moves under a finger but by a drawing of its own screen). The frame pins the freshness line, the notice
// and a failed pairing's line in the one pane, over the item, and each took a row of its own there: with the
// context behind its button, where the panel flows from the pane's top, the notice's coming pushed the question
// and every option down, its going let them up again, and so did a freshness line whose words wrapped. The notice
// is laid over the top of the panel now and takes no row, and the freshness line keeps a row of one height, over
// which a line that wraps lies. In a window 479 px tall, dev-menu's question open: Chat about this is refused by
// the test in hera's own form, whose line the page shows as its passing notice for 2 s; and the page's syncs are
// given a health that says the scanner silent and the notifications down, by which the freshness line gains two
// segments and wraps. Every option is read before, while and after each line stands.
test("noLineMovesAnOptionAsItComesAndGoes", async ({ page, profile, guard }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: one pane, in which the lines stand over the item");
  openForm("dev-menu");
  const seen = watch(profile.context);
  const size = page.viewportSize();
  if (size === null) throw new Error("the window has no size");
  await page.setViewportSize({ width: size.width, height: SHORT_WINDOW_PX });
  await openStream(page);
  const id = await openItem(page, "dev-menu");
  const item = page.getByTestId("item"), notice = page.getByTestId("stream-line"), chat = page.getByTestId("escape-chat");
  await expect(item).toHaveAttribute("data-context-behind", "true");
  // Chat is brought into the panel's view before anything is read, so that the press on it scrolls nothing.
  await chat.scrollIntoViewIfNeeded();
  await expect(chat).toBeEnabled();
  const before = await standsAtRest(page, OPTIONS, PANEL);
  expect(Object.keys(before.boxes).length, "the options of dev-menu's question, of " + JSON.stringify(before)).toBeGreaterThan(1);
  expect(outsideTheWindow(before), "the options that reach outside the window").toEqual([]);
  expect([before.notice, before.noticeHeight], "no notice stands yet").toEqual(["", 0]);

  // The passing notice: hera's refusal of the Chat, staged by the test, comes and is gone 2 s on.
  const lift = await refuse(page, "POST", "/v1/items/" + id + "/chat", CHAT_REFUSED.status, CHAT_REFUSED.code, CHAT_REFUSED.line);
  try {
    await chat.click();
    await expect(notice).toHaveText(CHAT_REFUSED.line);
    const under = await whatStands(page, OPTIONS, PANEL);
    expect([under.notice, under.noticeHeight > 0], "the notice stands, with its height, in the reading of the options").toEqual([CHAT_REFUSED.line, true]);
    // It is laid over the top of the panel, which with the context behind is the pane's scroller, and the panel is where it stood.
    expect(Math.abs(under.noticeTop - under.scrollerTop), "how far the notice's top stands from the panel's, of " + JSON.stringify(under)).toBeLessThanOrEqual(STILL_PX);
    expect(under.scrollerTop, "the panel's top under the notice").toBe(before.scrollerTop);
    expect(movedSince(before, under), "the options that moved as the notice came, from " + JSON.stringify(before)).toEqual([]);
    await expect(notice).toHaveText("", { timeout: NOTICE_GONE_MS });
    await expect(chat).toBeEnabled();
    expect(movedSince(before, await whatStands(page, OPTIONS)), "the options that moved as the notice went, from " + JSON.stringify(before)).toEqual([]);
  } finally {
    await lift();
  }
  // The Chat was refused by the test and reached hera in no form, and the item stands as it stood.
  expect(seen.responses("POST", "/chat").map((answer) => answer.status), "the one Chat, which the test refused").toEqual([CHAT_REFUSED.status]);
  await expect(item).toHaveAttribute("data-item", id);

  // The freshness line: two segments more, and its words wrap. The page does not hear its stream throughout, which
  // the item's bar says of itself in each of the three readings.
  const stage = await unheardFreshness(page);
  try {
    await expect(item).toHaveAttribute("data-item", id);
    const short = await standsAtRest(page, OPTIONS);
    await stage.longer();
    await expect(page.getByTestId("freshness")).toContainText(SCANNER_SILENT);
    const long = await standsAtRest(page, OPTIONS);
    expect(long.freshnessHeight, "the line's words wrap: it is drawn taller than its one line, of " + JSON.stringify([short, long])).toBeGreaterThan(short.freshnessHeight);
    expect(movedSince(short, long), "the options that moved as the freshness line grew, from " + JSON.stringify(short)).toEqual([]);
    await stage.shorter();
    const again = await standsAtRest(page, OPTIONS);
    expect(again.freshnessHeight, "the line is one line again").toBe(short.freshnessHeight);
    expect(movedSince(short, again), "the options that moved as the freshness line shrank, from " + JSON.stringify(short)).toEqual([]);
  } finally {
    await stage.end();
  }
  // Nothing was written to any item but the Chat that the test refused, and the browser wrote its one line for that refusal.
  expect(itemWrites(seen), "the writes to items").toEqual(["/v1/items/" + id + "/chat"]);
  expect(takeLines(guard, UNPROCESSABLE_LINE), "the browser's line for the staged refusal").toBe(1);
});
