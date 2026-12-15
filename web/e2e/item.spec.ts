// The runbook's rows for the item (the native app's runbook (tag
// native-final): "Task 40's steps", step 2, and what the item's screen owes
// the design), against the fixture fleet, in both engines: an option's tap held, recorded, and seen in the pane; an Undo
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
// one line (W7's Task 17). And, by its Task 33: a sheet that is its item's,
// and is neither drawn over the item a refusal brought the screen back to nor
// open again when its own item returns (case 26); the cover of a hidden
// page, which shuts the Reply's sheet and More options for good, the Reply's
// text kept for the next sheet (case 33; the review and the phone's filter
// are stream.spec.ts's); an item opened cold by its link, whose way back,
// Escape and Review put the stream in the entry's own place, beside an item
// opened from a row, which the browser's Back leaves, through a reload too,
// and a reload after the pass moved, which shows the item it moved to (case
// 35); and the depth of a new item's context in the time log, which is its
// own and never the one before's (the review's N15). And a press made in a
// document's first moments, before its first sync is in, on an item opened
// by its link: it waits for the page to be live and goes through as any
// answer, where it was refused as one made offline (src/core/app/arrival.ts).
//
// The run has one fleet, which the four projects use one after another: the
// steward's question is asked once for each fleet, so no test here lets an
// answer to it go, and a notice that was read stays read, so the test that
// reads one makes its own.
import type { Page, Route } from "@playwright/test";
import { fixture } from "../test/support/node";
import { expect, LIVE_WAIT_MS, NOT_FOUND_LINE, paced, pairIn, takeLines, test } from "./fixtures";
import { carriesNoThenChat } from "./support/chat";
import { CONFLICT_LINE, digestOf, objectOf, withItem, ZEROS } from "./support/digest";
import { readEnv } from "./support/env";
import { declare, fleet, openForm, paneHolds, paneText, scan, STEWARD_QUESTION, typedIn, typedOnce } from "./support/fleet";
import { uniqueName } from "./support/gateway";
import {
  ACT_WAIT_MS, alter, AT_ONCE_MS, backToTheStream, chatNeedsThePane, dump, FRAMES_MS, goOffline, goOnline, HAND_MS, HOLD_S, itemWrites, join, letPass, listedIds, live, longStream,
  member, middleOf, nextOf, noticeSaid, ofOpenItems, onlyPolls, onlyQuestions, open, openByLink, openItem, openListAnew, openStream, option, question, RECORDED_WAIT_MS, ROW_START, ROW_WAIT_MS, rowOf, saidBy, SECOND_WORD_MS, SETTLE_MS, setVisibility,
  standInClipboard,
  stopClock, takeCutLines, takeSelectReports, timeTheAdvance, watch, WRITE_WAIT_MS,
} from "./support/page";
import { movedSince, noticeInTheBand, outsideTheWindow, refuse, SCANNER_SILENT, standsAtRest, unheardFreshness, whatStands } from "./support/parity";

// How long after an Undo the steward's pane is read again: longer than the hold that was undone.
const AFTER_UNDO_MS = 8_000;
// The page's title while no Positron item, and no session that may be a Positron one, is in front (the design, section 8).
// The count stands first since J224 (2026-12-14); until then the title read `Inbox (n)`.
const INBOX_TITLE = /^(?:\(\d+\) )?Inbox$/;

// A tag in form that names no item.
const NO_SUCH_TAG = "0000000000000000";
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
const CHAT_REFUSED = { status: 422, code: "chat_unavailable", line: "Chat with this session at its terminal for now." };
const UNPROCESSABLE_LINE = "Failed to load resource: the server responded with a status of 422 (Unprocessable Entity)";
// How long the page's passing notice has to go: it stands for 2 s, and the session takes it away at its next tick, a second apart.
const NOTICE_GONE_MS = 8_000;
// How many notices a test joins to its page's syncs, so that the list is longer than its scroller (support/page.ts, longStream).
const LONG_ROWS = 30;
// How many questions the case of the double tap joins above its own poll, so that the list can be scrolled either way to bring the poll's row where an option stands (longStream).
const ABOVE_ROWS = 6;
// How far apart the two taps of a double tap are, of the page's clock: half the item's wait, and well inside the
// interval within which a system takes two taps for one double tap.
const DOUBLE_TAP_MS = 150;
// How much of the row and of an option a tap has around it, in CSS pixels, so that it is no tap on an edge of either.
const INSIDE_PX = 8;
// Every option of the item's screen; and its panel, which with the context behind is the pane's scroller.
const OPTIONS = '[data-testid="option"]';
const PANEL = '[data-testid="panel"]';
// hera's line for an answer to a version that it does not hold (C11), as a test's own refusal carries it under the code `item_changed`.
const CHANGED_LINE = "Item changed: look again.";
// Every sheet of the app is a modal dialog, and this is every one that is open.
const OPEN_DIALOGS = "dialog[open]";
// The sample `c17-poll`, a menu's routine poll, by its id; and how many options a test gives it, so that its bar offers More options.
const SAMPLE_POLL = "qna:2b3b5c56de32";
const SAMPLE_OPTIONS = 6;
// What a test types into a Reply that it never sends.
const NEVER_SENT = "Kept under the cover";
// The paths of the stream and of an item's screen.
const STREAM_URL = /\/stream$/;
const ITEM_PATH = /^\/item\/([0-9a-f]{16})$/;
// The name, on a page's window, of a mark that a load of the page would lose.
const LOADED_MARK = "inboxE2eItemMark";
// Every read of one item, whole: the path ends with the item's id, so no write to an item and no read of several is named.
const WHOLE_READS = "**/v1/items/*";
// The two contexts that a test serves in an item's place: one of many paragraphs, far longer than its scroller, by its last; and one line.
const LONG_PARAGRAPHS = 300;
const LAST_PARAGRAPH = "Paragraph " + String(LONG_PARAGRAPHS) + " of the long context.";
const SHORT_CONTEXT = "One line of context.";
// How far the context scrolled to its end is logged at the least: a whole percent, cut and never rounded up, of a
// depth that an engine may give a fraction of a pixel short of the whole.
const AT_THE_END = 99;

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

// J104 (the owner's word of 2026-12-02): "when I answer a question by tapping on an option, I want it to instantly
// go to the next item for me to answer that one (rather than prompting me to click a Next button, which really has
// no purpose being there)". The list's top row takes the answered one's place at the tap (J223, his word of
// 2026-12-14; until then the item that followed it in the list as it is shown); what he did is the strip's to say,
// with its Undo, through the hold; and no Next stands on either item.
test("anOptionTapShowsTheNextItemAtOnceAndIsHeldThenRecorded", async ({ page, guard, browserName }) => {
  openForm("dev-menu");
  openForm("dev-permission");
  await openStream(page);
  await expect(question(page, "dev-menu")).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(question(page, "dev-permission")).toBeVisible({ timeout: ROW_WAIT_MS });
  // The pass walks the list under its filter, here the questions alone: no chat, whose screen is its own, is among them.
  await onlyQuestions(page);
  const rows = await listedIds(page);
  const id = await openItem(page, "dev-menu");
  const follows = nextOf(rows, id);
  expect(follows, "the list holds another question: " + rows.join(" ")).not.toBeNull();
  const line = page.getByTestId("strip-line"), item = page.getByTestId("item"), nexts = page.getByTestId("bar-next");
  await expect(nexts, "an item that takes an answer offers no Next").toHaveCount(0);
  await page.getByTestId("option").and(page.locator('[data-key="2"]')).click();
  // At the tap: the list's top row, with its own question, and the strip of the answer he gave, with its Undo.
  await expect(item).toHaveAttribute("data-item", String(follows));
  await expect(page.getByTestId("panel-question")).not.toHaveText("");
  await expect(line).toHaveText("Answered Permissive \u00B7 dev-menu");
  await expect(page.getByTestId("strip-undo")).toBeVisible();
  await expect(nexts, "no Next after an answer").toHaveCount(0);
  await expect(line).toHaveText("\u2713 Recorded", { timeout: RECORDED_WAIT_MS });
  await expect(page.getByTestId("strip-undo")).toHaveCount(0);
  expect(paneText("dev-menu")).toContain("Using Permissive for the evaluation.");
  // Recorded, and the hold long over: the screen is still the item it went on to, and nothing brought it back or on.
  await expect(item).toHaveAttribute("data-item", String(follows));
  await expect(nexts).toHaveCount(0);
  await takeSelectReports(guard, browserName, 1);
});

// J223 (the owner's word of 2026-12-14): "It should always instantly show me the next question. ... the top item in
// the inbox should always be made visible the moment a question is answered on the right side." A question of the
// test's own stands in the middle of the list, two questions that hera does not hold above it (`longStream`) and
// the fleet's own under it. His answer on its screen shows the list's top row, not the row under the one he
// answered, and at once: within AT_ONCE_MS of the click by the page's own clock, measured in the page
// (`timeTheAdvance`), where an `expect` that polls for seconds would say nothing of it.
test("anAnswerOnARowInTheMiddleShowsTheListsTopRowAtOnce", async ({ fresh }, info) => {
  test.setTimeout(WAIT_TEST_MS);
  openForm("dev-menu");
  const { page } = await pairIn(fresh, uniqueName("top"));
  const end = await longStream(page, 0, 2);
  try {
    const asked = "ask:" + declare("dev-prose", ["--ask", "Show the list's top row next?", "--option", "A|The top row", "--option", "B|The row under"]);
    scan();
    await openStream(page);
    const row = rowOf(page, asked), item = page.getByTestId("item");
    await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
    await expect(question(page, "dev-menu")).toBeVisible({ timeout: ROW_WAIT_MS });
    // hera says a question just declared at one revision and then at the next, seconds later: the item is left until hera has said both.
    await page.waitForTimeout(SECOND_WORD_MS);
    // The list opened anew stands sorted, a section's newest first: the two that are an hour ahead, the question just declared, and the fleet's own under it.
    await openListAnew(page);
    await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
    const rows = await listedIds(page);
    const at = rows.indexOf(asked), top = nextOf(rows, asked), under = rows.slice(at + 1).find((one) => one !== "") ?? null;
    expect([at > 0, top === rows[0], under !== null && under !== top], "the question stands under the list's top row and over another: " + rows.join(" ")).toEqual([true, true, true]);
    await open(page, row);
    await expect(option(page, "A")).toBeEnabled();
    const took = await timeTheAdvance(page, asked);
    await option(page, "A").click();
    await expect(item, "the list's top row, not the row under the one he answered").toHaveAttribute("data-item", String(top));
    await expect(item).toHaveAttribute("data-bar", "options");
    await expect(page.getByTestId("panel-question")).not.toHaveText("");
    const ms = await took();
    console.log("measured [" + info.project.name + "] a plain question: the next item " + String(ms) + " ms after the click");
    expect(ms, "the next item stood on screen after the click").not.toBeNull();
    expect(ms ?? AT_ONCE_MS, "milliseconds from the click to the next item").toBeLessThan(AT_ONCE_MS);
    await expect(page.getByTestId("strip-line")).toHaveText("Answered The top row \u00B7 dev-prose");
    // And it stays there while hera takes the answer and records it.
    await expect(page.getByTestId("strip-line")).toHaveText("\u2713 Recorded", { timeout: RECORDED_WAIT_MS });
    await expect(item).toHaveAttribute("data-item", String(top));
  } finally {
    await end();
  }
});

// J223, where the row the screen comes to is a chat: a chat is an item of the pass, and its own screen is drawn in
// the item's place (`chat`, of src/ui/chat/ChatScreen.tsx), so the item's route then draws no `item` and is not
// blank. The list holds the fleet's questions and, under them, a chat. He opens the top question and takes the down
// chevron from each question to the one under it, which sets each aside; his answer on the last of them finds every
// question left set aside, so the first row he has not set aside is the chat: its screen stands at once, within
// AT_ONCE_MS of the click by the page's own clock.
test("aChatThatIsTheRowTheScreenComesToShowsOnItsOwnScreenAtOnce", async ({ fresh }, info) => {
  test.setTimeout(WAIT_TEST_MS);
  openForm("dev-menu");
  openForm("dev-permission");
  const { page } = await pairIn(fresh, uniqueName("chat-row"));
  await openStream(page);
  const item = page.getByTestId("item"), chat = page.getByTestId("chat");
  await expect(question(page, "dev-menu")).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(question(page, "dev-permission")).toBeVisible({ timeout: ROW_WAIT_MS });
  await page.waitForTimeout(SECOND_WORD_MS);
  await openListAnew(page);
  await expect(question(page, "dev-menu")).toBeVisible({ timeout: ROW_WAIT_MS });
  // The list: its questions, and then its chats.
  const rows = (await listedIds(page)).filter((one) => one !== "");
  const firstChat = rows.findIndex((one) => one.startsWith("chat:")), questions = rows.slice(0, firstChat < 0 ? 0 : firstChat), talk = rows[firstChat] ?? "";
  expect([questions.length >= 2, questions.every((one) => !one.startsWith("page:")), talk.startsWith("chat:")],
    "two questions and more, and a chat under the questions: " + rows.join(" ")).toEqual([true, true, true]);
  // The top question, and the down chevron from each question to the one under it.
  await open(page, rowOf(page, String(questions[0])));
  for (const under of questions.slice(1)) {
    await page.waitForTimeout(HAND_MS);
    await page.getByTestId("item-next").click();
    await expect(item, "the down chevron's next question").toHaveAttribute("data-item", under);
  }
  const last = String(questions.at(-1)), first = item.getByTestId("option").first();
  await expect(first).toBeEnabled();
  const took = await timeTheAdvance(page, last);
  await first.click();
  // Every question left is set aside: the chat is the first row he has not set aside, and its own screen stands in the item's place.
  await expect(chat, "the chat's own screen").toHaveAttribute("data-item", talk);
  await expect(item, "no item's screen beside the chat's").toHaveCount(0);
  await expect(chat.getByTestId("chat-back"), "the chat's screen is drawn, with its way back").toBeVisible();
  const ms = await took();
  console.log("measured [" + info.project.name + "] a chat as the next row: its screen " + String(ms) + " ms after the click");
  expect(ms, "the chat's screen stood after the click").not.toBeNull();
  expect(ms ?? AT_ONCE_MS, "milliseconds from the click to the chat's screen").toBeLessThan(AT_ONCE_MS);
});

// The steward's question is no row of the Inbox since J125 (John's word of 2026-12-03: "Just omit all conductor and steward messages
// altogether"): it is opened by the link to its tag. His Undo brings the screen back to it all the same, row or not (b134b5ee).
test("anUndoInsideTheHoldSendsNothing", async ({ page, profile }, info) => {
  const seen = watch(profile.context);
  await openStream(page, HOLD_S);
  const before = paneText("conductor-dev-steward");
  await openByLink(page, STEWARD_QUESTION);
  const item = page.getByTestId("item"), line = page.getByTestId("strip-line");
  await expect(item).toHaveAttribute("data-item", STEWARD_QUESTION);
  // The strip's Undo, and in the desktop projects Z, each on an answer of its own.
  const undos = info.project.name.endsWith("-phone") ? ["strip"] : ["strip", "z"];
  for (const [count, by] of undos.entries()) {
    const said = await saidBy(option(page, "A"));
    await page.getByTestId("option").and(page.locator('[data-key="A"]')).click();
    await expect(line).toHaveText("Answered " + said + " \u00B7 dev-steward");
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
  // The order of the screen (John's words of 2026-12-03; J121: "I want the buttons to be at the very top with the description and clarification below", and
  // J124: "I want the order to be: Title, Metadata, Buttons, Description"): right under the bar the question and then the header's lines, in a part of their
  // own; under it the panel with the answers; and under the panel what scrolls. The answers come after the title and before the description in the
  // document too, whose order Tab follows. The description is the capture's label, which is drawn once the item has been read whole, a moment after
  // its options in a WebKit: it is awaited, where the order was read at once and found no description there.
  await expect(page.getByTestId("item-capture-toggle")).toBeVisible();
  const order = await page.getByTestId("item").evaluate((root) => {
    const boxOf = (found: Element | null): DOMRect => {
      if (found === null) throw new Error("the item's screen lacks a part");
      return found.getBoundingClientRect();
    };
    const bar = boxOf(root.querySelector(":scope > .bar")), top = boxOf(root.querySelector(":scope > .item-top")), panel = boxOf(root.querySelector(":scope > .panel"));
    const scroller = root.querySelector(":scope > .item-scroll"), asked = root.querySelector('[data-testid="panel-question"]'), head = root.querySelector('[data-testid="item-header"]');
    const first = root.querySelector('[data-testid="option"]'), capture = root.querySelector('[data-testid="item-capture-toggle"]');
    const follows = (a: Element | null, b: Element | null): boolean => a !== null && b !== null && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    return {
      theTitleUnderTheBar: Math.abs(top.top - bar.bottom) <= 1, theQuestionOverTheHeader: boxOf(asked).bottom <= boxOf(head).top + 1 && boxOf(head).bottom <= top.bottom + 1,
      thePanelUnderTheTitle: Math.abs(panel.top - top.bottom) <= 1, whatScrollsUnderThePanel: Math.abs(boxOf(scroller).top - panel.bottom) <= 1,
      theDescriptionInWhatScrolls: capture !== null && scroller !== null && scroller.contains(capture) && boxOf(capture).top >= panel.bottom,
      inTheDocument: follows(asked, head) && follows(head, first) && follows(first, capture),
    };
  });
  expect(order).toEqual({ theTitleUnderTheBar: true, theQuestionOverTheHeader: true, thePanelUnderTheTitle: true, whatScrollsUnderThePanel: true, theDescriptionInWhatScrolls: true, inTheDocument: true });
  // The menu's context is a terminal's raw capture: it stands under the panel, shut, and opens in place at its label (the owner's ruling of 2026-11-30).
  await expect(page.getByTestId("item-context")).toHaveCount(0);
  await expect(page.getByTestId("item-capture-toggle")).toHaveAttribute("aria-expanded", "false");
  await page.getByTestId("item-capture-toggle").click();
  await expect(page.getByTestId("item-context")).toHaveAttribute("data-format", "pane");
  await page.getByTestId("item-capture-toggle").click();
  await expect(page.getByTestId("item-context")).toHaveCount(0);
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
    const notice = page.locator('[data-testid="row"][data-item][data-kind="notice"]').filter({ hasText: reason });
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
    // A notice's Next is its bar's own, and the one Next there is (J104): one press marks it read and goes on.
    await expect(page.getByTestId("bar-next")).toBeEnabled({ timeout: ACT_WAIT_MS });
    await page.getByTestId("bar-next").click();
    await expect(page.getByTestId("strip-line")).toHaveText("Marked read \u00B7 dev-limited");
    await expect(page.locator('[data-testid="item"][data-item="' + id + '"]'), "the screen went on from the notice").toHaveCount(0);
    // The down chevron skips each item that is left, to the end of the pass.
    const item = page.getByTestId("item"), chevron = page.getByTestId("item-next");
    for (let skips = 0; skips < 40 && (await chevron.count()) > 0 && (await item.count()) > 0; skips += 1) {
      const shown = await item.getAttribute("data-item");
      if (shown === null) break;
      await page.getByTestId("item-next").click();
      await expect(page.locator('[data-testid="item"][data-item="' + shown + '"]')).toHaveCount(0);
    }
    // Since J92 the fleet's stall makes no notice, so this test's own may be the one notice of the stream: the pass then ends
    // at his own Next. In one pane the screen gives way to the list (J104). Beside a list the detail shows no item and says no line
    // of the pass's end (J126, John's word of 2026-12-03: "If the inbox is empty, there should be no content on the right"); until
    // that day it read `End of stream` or `Stream clear` there.
    if (info.project.name.endsWith("-phone") && (await item.count()) === 0) await expect(page).toHaveURL(STREAM_URL);
    else {
      await expect(page.locator('[data-testid="item"][data-item], [data-testid="panel-question"]')).toHaveCount(0);
      // And its bar holds no control that names or walks an item: none could be pressed to any end over an empty pane.
      await expect(page.locator('[data-testid="item-back"], [data-testid="item-prev"], [data-testid="item-next"], [data-testid="item-menu"], [data-testid="item-position"]')).toHaveCount(0);
    }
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
  await expect(page.getByTestId("pane-title")).toHaveText("Terminal view dev-menu");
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
  // chat's own screen, which is drawn once hera has opened the chat. The steward's question is no row since J125, and
  // is opened by the link to its tag.
  if (info.project.name.endsWith("-phone")) await page.getByTestId("item-back").click();
  await openByLink(page, STEWARD_QUESTION);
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
// pane is pushed over the item, by a click of the bar's Pane that the page itself makes, and left again by Escape:
// back from the pane no menu is open, and a digit answers. A press anywhere outside an open menu shuts it, the
// pane's own Back among them, and so does the focus leaving it (the polish wave's audit 2, row 9: until then this
// test gave Pane the focus and pressed Return), so the click is one that no pointer presses and that moves no
// focus, as a reader of the page makes it. A menu left in the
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
    await expect(page.getByTestId("strip-line")).toHaveText("Answered " + (key === "1" ? "Strict" : "Permissive") + " \u00B7 dev-menu");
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

  // The pane pushed over the item under the open menu, by a click with no pointer and no focus, and left again by the keyboard.
  await openMenu();
  // The menu stands open as Pane is pressed: it is under an open menu that the pane is pushed.
  await expect(more, "the menu is open as Pane is pressed").toHaveAttribute("aria-expanded", "true");
  await expect(entry, "the menu's entry has the focus still").toBeFocused();
  await page.getByTestId("item-pane").evaluate((button: HTMLElement) => button.click());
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

  // J104: the screen goes on at the tap to the other question, whose options wait in their turn. The second tap of
  // a double tap, where the answered option stood, answers nothing of it, and moves nothing.
  await letPass(page, FRAMES_MS);
  await expect(item).toHaveAttribute("data-item", second);
  await expect(page.getByTestId("bar-next"), "no Next after an answer").toHaveCount(0);
  await wait();
  await page.touchscreen.tap(at.x, at.y);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(itemWrites(seen), "the second tap of a double tap, on the item the screen went on to").toEqual([write(first)]);
  await expect(item).toHaveAttribute("data-item", second);
  // A tap where one of its options stands, inside its wait, answers nothing; and one tap answers once the wait has had its time.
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

  // None is left under the filter: the pass ended at his answer, and in one pane the screen gives way to the list (J104).
  await page.clock.resume();
  await expect(page).toHaveURL(STREAM_URL);
  await expect(item).toHaveCount(0);
  await expect(page.getByTestId("stream")).toBeVisible();
  // Each session takes its one answer in its pane.
  await paneHolds("dev-permission", "The fixture tests pass.");
  await typedOnce("dev-prose", typed, LET_GO);
  expect(itemWrites(seen)).toHaveLength(2);
  await takeSelectReports(guard, browserName, 1);
});

// What case 24 of the reviews' list still owed: the literal double tap (S6.5; the design, section 8: `SETTLE_MS`
// of src/core/settle.ts). In one column the item's screen stands in the list's place, its options under its title
// and its metadata, near the head of the pane, since John's words of 2026-12-03 (J121, J124: "Title, Metadata,
// Buttons, Description"; they stood at the pane's foot before, when this was the case of a low row), where a row
// high in the list stood a moment before: the second tap of a double tap on such a row lands on an option of the
// item that the first tap opened. A long list, and a routine poll of the test's own in it, whose two options stand
// side by side on its screen: the screen is opened once, to read where they stand, and left; the list is then
// scrolled until the poll's row stands where one of them stood, and the point of the taps is inside both, in what
// the list shows of the row: its box inside the scroller's, clear of a section's head that is kept at the
// scroller's top. The long list has six questions above the poll's (ABOVE_ROWS), which hera does not hold and no
// tap of the test touches, so that the list can be scrolled to bring the row there. And a question's row has its
// options under its lines, each a button that answers at a tap: the first tap is the one that opens the row, so it
// is aimed inside the row's own control, its lines, and the list is scrolled by that control's box.
// Under the page's stopped clock the row is tapped there, and 150 ms of that clock later,
// inside the item's wait, the same point is tapped again: the item's screen stands by then, the option stands
// under the tap, and nothing is written. Once the wait has had its time one tap there answers, by the screen's
// path, and the poll's session takes it.
test("aDoubleTapOnAHighRowAnswersNothing", async ({ fresh }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: a finger, and the item's screen in the list's place");
  test.setTimeout(WAIT_TEST_MS);
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("double"));
  const end = await longStream(page, LONG_ROWS, ABOVE_ROWS);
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
    // The list is scrolled until the middle of the row's own control stands at the middle of an option's place, or
    // as near to it as the list goes; and the tap is aimed at the middle of what that place shares with what the
    // list shows of that control: its box inside the scroller's, under a section's head that is kept over it.
    let aim: { key: string; x: number; y: number } | null = null;
    const placed: unknown[] = [];
    for (const one of stand) {
      const now = await row.getByTestId("row-open").evaluate((element, middle) => {
        const scroller = element.closest(".scroll");
        if (scroller === null) throw new Error("the list has no scroller");
        const box = element.getBoundingClientRect();
        scroller.scrollTop += (box.top + box.bottom) / 2 - middle;
        const stands = element.getBoundingClientRect();
        // A head stands over a row's control only while it is kept at the scroller's top: in the list's flow the two are one after the other.
        const heads = [...scroller.querySelectorAll(".run-head")].map((head) => head.getBoundingClientRect()).filter((head) => head.bottom > stands.top && head.top < stands.bottom);
        return { top: Math.max(stands.top, scroller.getBoundingClientRect().top, ...heads.map((head) => head.bottom)), bottom: Math.min(stands.bottom, scroller.getBoundingClientRect().bottom) };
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
    expect(await page.evaluate((at) => document.elementFromPoint(at.x, at.y)?.closest("[data-testid]")?.getAttribute("data-testid") ?? null, point),
      "the first tap is aimed at the row's own control, and at none of its option buttons, " + said).toBe("row-open");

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
  // A poll joined to the page's syncs, which no key of this test answers: the third poll of the list, from which J
  // goes on below. Until J125 (John's word of 2026-12-03) the steward's question was that poll, and it is no row now.
  const endJoined = await longStream(page, 0, 1);
  // A routine poll of the test's own, for the version that is shown anew.
  const asked = "ask:" + declare("dev-prose", ["--ask", "Keep the fixture pass waiting?", "--option", "A|Keep", "--option", "B|Let go", "--blocking"]);
  scan();
  await openStream(page);
  const item = page.getByTestId("item"), menu = question(page, "dev-menu"), joined = rowOf(page, JOINED_POLL), poll = rowOf(page, asked);
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(poll).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(joined).toBeVisible();
  const id = (await menu.getAttribute("data-item")) ?? "";
  const write = (of: string): string => "/v1/items/" + of + "/answer";
  // The pass walks the stream under its filter, here its polls that are not risky: the declared one, dev-menu's and
  // the joined one.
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

  // From the joined poll J skips to the one poll the pass has left, dev-menu's, whose options wait: a digit
  // at once answers nothing, and the same digit answers once the wait has had its time, by the keyboard's path.
  await backToTheStream(page);
  await joined.getByTestId("row-open").click({ position: ROW_START });
  await letPass(page, FRAMES_MS);
  await expect(item).toHaveAttribute("data-item", JOINED_POLL);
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
  await endJoined();
  // The line is the test's own doing, once for each read of the item that it changed.
  guard.violations.splice(0, guard.violations.length, ...guard.violations.filter((line) => line !== differs));
  expect(takeLines(guard, differs)).toBeGreaterThan(0);
  await takeSelectReports(guard, browserName, 1);
});

// Case 39 of the reviews' list (S6.6; `undoTaker` of src/ui/keys.ts). From 700 the list stands beside the item,
// and while its filter is open the list is in front for the keys; the strip's Undo is no key, and stays the item's
// screen's, whose undo brings the pass back to the item of the write. dev-menu's question is answered on its
// screen, under a hold of 5 s, and the pass goes on at his Next; the list's filter is opened, a panel of the list's own; and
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
    await expect(line).toHaveText("Answered Strict \u00B7 dev-menu");
    // The screen goes on from the item at the tap (J104).
    await expect(page.locator('[data-testid="item"][data-item="' + id + '"]'), "the pass has moved on").toHaveCount(0);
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
// and every option down, its going let them up again, and so did a freshness line whose words wrapped. Task 17 laid
// the notice over the top of the panel; since J95 it stands in the foot band, under the panel, whose room is there
// always, and the freshness line kept a row of one height, over which a line that wrapped lay. Since J116 (John's
// ruling of 2026-12-02) an item's page has no such row: the line is its dot and one word in the bar's end, a
// control of one size whatever the line says, and its words are its name. In a window 479 px tall, dev-menu's question open: Chat about this is refused by
// the test in hera's own form, whose line the page shows as its passing notice for 2 s; and the page's syncs are
// given a health that says the scanner silent and the notifications down, by which the freshness line gains two
// segments, in its name, and its control stands as it stood. Every option is read before, while and after each line stands.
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
    // It stands in the foot band, under the panel, which with the context behind is the pane's scroller, and the band and the panel are where they stood (J95).
    expect(noticeInTheBand(before, under), "the notice inside the band, and the band where it stood, of " + JSON.stringify([before, under])).toBe(true);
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

  // The freshness line: two segments more, which the bar's control says in its name and draws none of, in the box
  // it had. The page does not hear its stream throughout, which the item's bar says of itself in each of the three
  // readings.
  const stage = await unheardFreshness(page);
  try {
    await expect(item).toHaveAttribute("data-item", id);
    const line = page.getByTestId("freshness");
    await expect(line).toHaveText("Offline");
    const short = await standsAtRest(page, OPTIONS), shortBox = await line.boundingBox();
    await stage.longer();
    await expect(line).toHaveAttribute("aria-label", new RegExp(SCANNER_SILENT));
    await expect(line, "the bar draws the line's first word and no more").toHaveText("Offline");
    const long = await standsAtRest(page, OPTIONS);
    expect([long.freshnessHeight, await line.boundingBox()], "the line's control stands as it stood with two segments more, of " + JSON.stringify([short, long])).toEqual([short.freshnessHeight, shortBox]);
    expect(movedSince(short, long), "the options that moved as the freshness line grew, from " + JSON.stringify(short)).toEqual([]);
    await stage.shorter();
    const again = await standsAtRest(page, OPTIONS);
    expect([again.freshnessHeight, await line.boundingBox()], "and with the two gone").toEqual([short.freshnessHeight, shortBox]);
    expect(movedSince(short, again), "the options that moved as the freshness line shrank, from " + JSON.stringify(short)).toEqual([]);
  } finally {
    await stage.end();
  }
  // Nothing was written to any item but the Chat that the test refused, and the browser wrote its one line for that refusal.
  expect(itemWrites(seen), "the writes to items").toEqual(["/v1/items/" + id + "/chat"]);
  expect(takeLines(guard, UNPROCESSABLE_LINE), "the browser's line for the staged refusal").toBe(1);
});

// The one poll that `longStream(page, 0, 1)` joins to a page's syncs (e2e/support/page.ts).
const JOINED_POLL = "qna:fffffffffff1";

// What the page's time log holds of the item `id`: each record's outcome and the deepest scroll of its context, oldest opened first.
async function loggedDepths(page: Page, id: string): Promise<{ outcome: unknown; depth: unknown }[]> {
  const records: unknown = member(member(JSON.parse(await dump(page)), "stores"), "timing");
  if (!Array.isArray(records)) throw new Error("the dump names no store timing");
  return records.map((record: unknown) => member(record, "value")).filter((value) => member(value, "item_id") === id)
    .map((value) => ({ outcome: member(value, "outcome"), depth: member(value, "max_scroll_percent") }));
}

// J104, of a refusal ("If the answer is refused, he is told on the strip, and the item comes back into the list
// where it stood; do not yank him back to it"), on the ground of case 26 of the reviews' list (S6.4, S6.9: a sheet
// is its item's). dev-menu's question is answered by a tap, and the screen goes on at the tap, to another poll,
// whose Reply is opened: a text sheet, or the letter sheet of a steward's question. The answer's call is held by
// the test meanwhile and then refused in hera's own form, as hera refuses an answer to a version it does not hold,
// so that it reaches hera in no form. The refusal moves nothing: the screen is still the other poll's, under its
// sheet, and the strip says hera's line in the foot band. dev-menu's question is a row of the list again, and
// opened from that row it takes an answer as before. The pass is held to the polls by the filter, so that it comes
// to no chat. The other poll is the router's card of the wire sample, whose Reply hera offers, joined to the syncs of
// a device of the test's own: until J125 (John's word of 2026-12-03) it was the steward's question, which is no row
// now, and dev-menu's was then the list's one poll, at whose answer the pass ended.
test("aRefusedAnswerHeWentOnFromLeavesTheItemHeIsOnAndItsSheetAsTheyAre", async ({ fresh, guard, browserName }, info) => {
  openForm("dev-menu");
  const before = paneText("dev-menu");
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("refused"));
  const card = objectOf(JSON.parse(fixture("c17-poll-r6")) as unknown);
  const other = { ...card, id: "qna:2b3b5c56de39", tag: "2805c8d5d9dfcc19", native: { ...objectOf(card["native"]), router_id: "2b3b5c56de39" } };
  const endJoined = await join(page, [{ ...other, display_digest: await digestOf({ item: other }) }]);
  await openStream(page);
  const item = page.getByTestId("item"), sheet = page.getByTestId("sheet"), dialogs = page.locator(OPEN_DIALOGS), reply = page.getByTestId("escape-reply");
  await expect(question(page, "dev-menu")).toBeVisible({ timeout: ROW_WAIT_MS });
  await onlyPolls(page);
  const first = await openItem(page, "dev-menu");
  const write = "/v1/items/" + first + "/answer";

  // The answer's call waits with the test, and is refused once the test lets it go.
  let asked: () => void = () => undefined, letGo: () => void = () => undefined;
  const made = new Promise<void>((resolve) => { asked = resolve; }), released = new Promise<void>((resolve) => { letGo = resolve; });
  const answers = (url: URL): boolean => url.pathname === write;
  const refusedLate = async (route: Route): Promise<void> => {
    asked();
    await released;
    await route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: { code: "item_changed", reason: CHANGED_LINE, args: {}, retry_after_s: null } }) });
  };
  await page.route(answers, refusedLate);
  try {
    await option(page, "1").click();
    await made;
    // The screen goes on at the tap, while the answer's call is still out, to another item, and that item's Reply is opened over it.
    await expect(item, "the pass has moved on").not.toHaveAttribute("data-item", first);
    await expect(item, "the pass came to another item").toHaveAttribute("data-item", /./);
    const second = (await item.getAttribute("data-item")) ?? "";
    await expect(reply).toBeEnabled({ timeout: WRITE_WAIT_MS });
    await reply.click();
    await expect(sheet).toHaveAttribute("data-sheet", /^(?:reply|condition)$/);
    await expect(dialogs).toHaveCount(1);
    await expect(item).toHaveAttribute("data-item", second);

    // hera's refusal, late: the strip says it, and the screen is where he is, under the sheet he opened.
    letGo();
    // It says that the answer was not sent, which answer of which session's, and hera's line as it stands (John's word of 2026-12-05).
    await expect(page.getByTestId("strip-line")).toHaveText("Not sent \u00B7 Strict \u00B7 dev-menu \u00B7 " + CHANGED_LINE, { timeout: WRITE_WAIT_MS });
    await page.waitForTimeout(HAND_MS);
    await expect(item, "the refusal brought the screen back to nothing").toHaveAttribute("data-item", second);
    await expect(sheet, "the sheet he opened stands").toHaveAttribute("data-sheet", /^(?:reply|condition)$/);
    await expect(dialogs).toHaveCount(1);
    await page.getByTestId("sheet-cancel").click();
    await expect(dialogs).toHaveCount(0);
    await expect(item).toHaveAttribute("data-item", second);

    // The refused question is a row of the list again: opened from it, by his own press, it takes an answer as before.
    if (info.project.name.endsWith("-phone")) await backToTheStream(page);
    await open(page, rowOf(page, first));
    await expect(option(page, "1")).toBeEnabled({ timeout: WRITE_WAIT_MS });
    await expect(sheet, "no sheet opens by itself").toHaveCount(0);
  } finally {
    letGo();
    await page.unroute(answers, refusedLate);
    await endJoined();
  }
  // The one answer was refused by the test and reached hera in no form: dev-menu's menu stands as it stood.
  expect(seen.responses("POST", "/answer").map((answer) => answer.status), "the one answer, which the test refused").toEqual([409]);
  expect(itemWrites(seen), "the writes to any item").toEqual([write]);
  expect(paneText("dev-menu")).toBe(before);
  await expect.poll(() => guard.console, "the browser's line for the staged refusal").toContain(CONFLICT_LINE);
  expect(takeLines(guard, CONFLICT_LINE)).toBe(1);
  await takeSelectReports(guard, browserName, 1);
});

// Case 33 of the reviews' list, the item's two sheets (the look-and-feel addendum, 4.15; `drawn` of
// src/core/item/over.ts, which the screen asks with the root's cover, `hidden`, in src/ui/item/ItemScreen.tsx). A
// sheet is a modal dialog, which the browser draws above the cover of a hidden page, and the picture a system takes
// of a page in the background must hold nothing of an item: so the drawing that covers the root draws no sheet,
// and lets go of it for good. The Reply's sheet on dev-menu's question, with a text typed and never sent; and More
// options on a poll of six options, a wire sample joined to the page's syncs, which hera does not hold. Each in
// turn: the page is hidden, and no dialog is open under the cover; it is shown again, and none opens by itself.
// The Reply's text is there when Reply is opened again: it is the flow's draft, which no cover takes of an item
// that is no Positron item. Nothing is written to any item. The review of the answers not sent and the phone's
// filter are held by the test of this name in stream.spec.ts.
test("theCoverShutsEveryDialogAndNoneReopens", async ({ fresh }, info) => {
  test.setTimeout(WAIT_TEST_MS);
  openForm("dev-menu");
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("cover"));
  const read: unknown = JSON.parse(fixture("c17-poll"));
  const six = { ...objectOf(read), options: Array.from({ length: SAMPLE_OPTIONS }, (_, place) => ({
    key: String(place + 1), label: "Lane " + String(place + 1), description: null, recommended: false, enabled: true, disabled_reason: null,
  })) };
  const end = await join(page, [{ ...six, display_digest: await digestOf({ item: six }) }]);
  try {
    await openStream(page);
    const item = page.getByTestId("item"), sheet = page.getByTestId("sheet"), dialogs = page.locator(OPEN_DIALOGS), cover = page.getByTestId("cover");
    const reply = page.getByTestId("escape-reply"), field = page.getByTestId("sheet-text");
    // The page hidden under the open sheet `what`, and shown again: no dialog is open under the cover, and none opens by itself after it.
    const hiddenAndShown = async (what: string): Promise<void> => {
      await expect(dialogs, what + " is a modal dialog").toHaveCount(1);
      await setVisibility(page, "hidden");
      await expect(cover).toBeVisible();
      await expect(dialogs, "no dialog is open under the cover: " + what).toHaveCount(0);
      await expect(sheet).toHaveCount(0);
      await setVisibility(page, "visible");
      await expect(cover).toBeHidden();
      await live(page);
      await page.waitForTimeout(HAND_MS);
      await expect(dialogs, "shown again, nothing opens by itself: " + what).toHaveCount(0);
      await expect(sheet).toHaveCount(0);
    };

    // The Reply's sheet, with a text typed.
    const id = await openItem(page, "dev-menu");
    await reply.click();
    await expect(sheet).toHaveAttribute("data-sheet", "reply");
    await field.fill(NEVER_SENT);
    await hiddenAndShown("the Reply's sheet");
    await expect(item).toHaveAttribute("data-item", id);
    // Opened again by hand, the Reply holds the text that was typed.
    await expect(reply).toBeEnabled({ timeout: WRITE_WAIT_MS });
    await reply.click();
    await expect(sheet).toHaveAttribute("data-sheet", "reply");
    await expect(field).toHaveValue(NEVER_SENT);
    await page.getByTestId("sheet-cancel").click();
    await expect(sheet).toHaveCount(0);

    // More options, on the poll of six.
    if (info.project.name.endsWith("-phone")) await backToTheStream(page);
    await open(page, rowOf(page, SAMPLE_POLL));
    await page.getByTestId("more-options").click();
    await expect(sheet).toHaveAttribute("data-sheet", "more-options");
    await expect(sheet.getByTestId("sheet-option")).toHaveCount(SAMPLE_OPTIONS);
    await hiddenAndShown("More options");
    await expect(item).toHaveAttribute("data-item", SAMPLE_POLL);
    await expect(item).toHaveAttribute("data-bar", "options");
    expect(itemWrites(seen), "nothing was written to any item").toEqual([]);
  } finally {
    await end();
  }
});

// Case 35 of the reviews' list (D14; `wayBack`, `passOwed` and `passStep` of src/core/app/routes.ts; John's J56, by
// which the history's entry follows the pass). Three things of an item's entry, on a device of the test's own.
//
// An item opened from its row is one new entry, whose state names the item: the browser's Back leaves it for the
// list, and does so through a reload of the page too, since a pushed entry keeps its state and the entries before it.
//
// A move of the pass writes no entry, and the entry follows it: its path comes to name the item the pass moved to,
// by J in the desktop projects and by the down chevron on a phone, so that a reload shows that item, and not the
// one the pass began at; and one Back of the browser leaves the pass from there.
//
// An item opened cold, by a load of its own address as a link, a second tab or a notification opens it, has
// nothing of the page before it: its entry's state names no item, and the browser's Back would leave the inbox or
// do nothing. So the screen's own way back puts the stream in the entry's place: the bar's way back, in the four
// projects; Escape, in the desktop projects; and Review at the end of the pass, in the desktop projects, where the
// list beside the item holds the pass to the polls by its filter (on a phone a cold item's pass is unfiltered,
// and comes to a chat that waits for a reply, whose screen offers no way on that writes nothing). Each lands on
// `/stream` with `history.length` as it was and with no load of the page, which a mark on the window shows; and
// through the walk to the pass's end the entry gains no item, so that Review's way is the stream still.
test("aColdItemGoesBackToTheStreamInItsOwnEntry", async ({ fresh, guard, browserName }, info) => {
  const keyboard = !info.project.name.endsWith("-phone");
  test.setTimeout(WAIT_TEST_MS);
  openForm("dev-menu");
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("cold"));
  await openStream(page);
  const item = page.getByTestId("item"), stream = page.getByTestId("stream"), shown = item.or(page.getByTestId("chat")), menu = question(page, "dev-menu");
  const entries = (): Promise<number> => page.evaluate(() => history.length);
  const state = (): Promise<unknown> => page.evaluate(() => history.state as unknown);
  const tagNow = (): string => ITEM_PATH.exec(new URL(page.url()).pathname)?.[1] ?? "";
  // The stream stands in front, at its own path, with no item's screen.
  const atTheStream = async (): Promise<void> => {
    await expect(page).toHaveURL(STREAM_URL);
    await expect(shown).toHaveCount(0);
    await expect(stream).toBeVisible();
  };

  // From its row: one new entry, which names the item, and the browser's Back leaves it.
  const atTheList = await entries();
  const id = await open(page, menu);
  const tag = tagNow();
  expect(tag, "the tag in the path of the item's route").not.toBe("");
  expect([await entries(), await state()], "a row's open is one entry, whose state names its item").toEqual([atTheList + 1, { v: 1, item_id: id }]);
  await page.goBack();
  await atTheStream();
  // And through a reload: the entry keeps its state, and Back is the list still.
  await open(page, menu);
  await paced(page);
  await page.reload();
  await expect(item).toHaveAttribute("data-item", id, { timeout: LIVE_WAIT_MS });
  expect(await state(), "the entry's state after the reload").toEqual({ v: 1, item_id: id });
  await page.goBack();
  await atTheStream();
  await live(page);

  // The pass moves on: no entry is written, the entry's path follows, and a reload shows the item the pass moved to.
  await open(page, menu);
  const beforeTheMove = await entries();
  await page.waitForTimeout(HAND_MS);
  if (keyboard) await page.keyboard.press("j");
  else await page.getByTestId("item-next").click();
  await expect(shown, "the pass has moved on").not.toHaveAttribute("data-item", id);
  await expect(shown, "the pass came to another item").toHaveAttribute("data-item", /./);
  const movedTo = (await shown.getAttribute("data-item")) ?? "";
  await expect.poll(tagNow, "the entry's path follows the pass").not.toBe(tag);
  const movedTag = tagNow();
  expect([movedTag === "", await entries()], "the move wrote no entry").toEqual([false, beforeTheMove]);
  expect(member(await state(), "item_id"), "the entry names the item the pass moved to").toBe(movedTo);
  await paced(page);
  await page.reload();
  await expect(shown, "the reload shows the item the pass moved to").toHaveAttribute("data-item", movedTo, { timeout: LIVE_WAIT_MS });
  expect(tagNow()).toBe(movedTag);
  await page.goBack();
  await atTheStream();
  await live(page);

  // Cold: a load of the item's own address. The entry names no item; the window is marked, which a load would lose.
  const cold = async (): Promise<number> => {
    await paced(page);
    await page.goto("/item/" + tag);
    await expect(item).toHaveAttribute("data-item", id, { timeout: LIVE_WAIT_MS });
    expect(member(await state(), "item_id"), "the entry of an item opened by its link names no item").toBeUndefined();
    await page.evaluate((name) => { Reflect.set(window, name, true); }, LOADED_MARK);
    return entries();
  };
  // The stream in the cold entry's own place: no entry more or fewer, and the very page.
  const inItsOwnEntry = async (were: number, by: string): Promise<void> => {
    await atTheStream();
    expect([await entries(), await page.evaluate((name): unknown => Reflect.get(window, name), LOADED_MARK)], by + ": the entries, and the mark of the page that was loaded cold")
      .toEqual([were, true]);
  };
  let were = await cold();
  await page.getByTestId("item-back").click();
  await inItsOwnEntry(were, "the way back");
  if (keyboard) {
    were = await cold();
    await page.waitForTimeout(HAND_MS);
    await page.keyboard.press("Escape");
    await inItsOwnEntry(were, "Escape");

    // The whole pass, which the list's filter holds to the polls: every move of the walk is the entry's own. Until J126 a line
    // stood at the pass's end with a Review that went back in the entry, and until J223 (John's word of 2026-12-14, of a blank
    // pane over four rows) the down chevron on the last row ended the pass and left the pane clear. Now the pass starts again
    // there and goes on down the list: once round, the screen shows the item the walk began at, and Escape is the way back as from any item.
    were = await cold();
    await onlyPolls(page);
    const polls = (await listedIds(page)).filter((one) => one !== "");
    expect(polls, "the list, held to its polls, has the item opened cold").toContain(id);
    for (const _ of polls) {
      const at = (await item.getAttribute("data-item")) ?? "";
      await page.getByTestId("item-next").click();
      if (polls.length > 1) await expect(item, "the down chevron shows another poll").not.toHaveAttribute("data-item", at);
      await expect(item).toHaveAttribute("data-item", /./);
      await page.waitForTimeout(HAND_MS);
    }
    await expect(item, "once round the list, the pass has started again and come to the item it began at").toHaveAttribute("data-item", id);
    expect([await entries(), member(await state(), "item_id")], "the walk round the pass wrote no entry, and the entry gained no item").toEqual([were, undefined]);
    await page.keyboard.press("Escape");
    await inItsOwnEntry(were, "the way back after the walk round the pass");
    await takeSelectReports(guard, browserName, 1);
  }
  expect(itemWrites(seen), "nothing was written to any item").toEqual([]);
});

// The review's N15 (S6.12; src/ui/item/ItemScreen.tsx, the scroller's key: the context's scroller is its item's
// own, a new element for each item). dev-menu's question is served with a context of three hundred paragraphs, and
// every other item with one line: the context is no part of an item's digest, so each is the version hera holds.
// The long context is scrolled to its end, and the down chevron moves the pass on to a poll whose one line
// leaves its scroller nothing to scroll. That item's scroller stands at its own top, and once its screen is left
// the time log holds the two records: the first skipped at its end, and the second left at a depth of 0, its own.
// Drawn in the scroller of the item before, it was first drawn at that one's offset and told of that depth: a
// scroller with nothing to scroll then reads as scrolled to its end, and the log said 100. The pass is held to the
// polls by the filter: a chat is no item of the log's. The poll of one line is one joined to the page's syncs, its
// one line with it: until J125 (John's word of 2026-12-03) the steward's question was the list's other poll, and it
// is no row now, so that the chevron ended the pass where no other poll happened to stand.
test("aNewItemsDepthStartsAtItsOwn", async ({ fresh, guard, browserName }) => {
  openForm("dev-menu");
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("depth"));
  let first = "";
  const long = Array.from({ length: LONG_PARAGRAPHS }, (_, place) => "Paragraph " + String(place + 1) + " of the long context.").join("\n\n");
  const endReads = await alter(page, WHOLE_READS, (answer) => {
    const id = member(member(answer, "item"), "id");
    if (typeof id !== "string") return answer;
    return withItem(answer, { context_format: "markdown", context: id === first ? long : SHORT_CONTEXT });
  });
  // Joined after the reads are altered, so that the read of the joined poll, which hera does not hold, is answered by the join.
  const sample = objectOf(JSON.parse(fixture("c17-poll")) as unknown);
  const other = { ...sample, id: "qna:2b3b5c56de3a", tag: "2805c8d5d9dfcc1a", native: { ...objectOf(sample["native"]), router_id: "2b3b5c56de3a" }, context_format: "markdown",
    context: SHORT_CONTEXT };
  const endJoined = await join(page, [{ ...other, display_digest: await digestOf({ item: other }) }]);
  const end = async (): Promise<void> => {
    await endJoined();
    await endReads();
  };
  await openStream(page);
  const item = page.getByTestId("item"), context = page.getByTestId("item-context"), scroller = page.locator(".item-scroll"), menu = question(page, "dev-menu");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(rowOf(page, String(other.id))).toBeVisible({ timeout: ROW_WAIT_MS });
  await onlyPolls(page);
  first = (await menu.getAttribute("data-item")) ?? "";
  try {
    // The long context, scrolled to its end.
    await open(page, menu);
    await expect(context).toContainText(LAST_PARAGRAPH);
    const depth = await scroller.evaluate((box) => {
      box.scrollTop = box.scrollHeight;
      return { top: box.scrollTop, room: box.scrollHeight - box.clientHeight };
    });
    expect(depth.room, "how much longer the long context is than its scroller").toBeGreaterThan(0);
    expect(depth.top, "how far the long context is scrolled").toBeGreaterThan(0);
    await page.waitForTimeout(HAND_MS);

    // Next: an item of one line, in a scroller of its own, at its own top.
    await page.getByTestId("item-next").click();
    await expect(item, "the pass has moved on").not.toHaveAttribute("data-item", first);
    await expect(item, "the pass came to another item").toHaveAttribute("data-item", /./);
    const second = (await item.getAttribute("data-item")) ?? "";
    await expect(context).toHaveText(SHORT_CONTEXT);
    expect(await scroller.evaluate((box) => [box.scrollTop, box.scrollHeight - box.clientHeight]), "where the second item's scroller stands, and what it has to scroll").toEqual([0, 0]);
    await page.waitForTimeout(HAND_MS);
    await backToTheStream(page);

    // The log: the first item at its end, and the second at its own depth.
    await expect.poll(async () => [await loggedDepths(page, first), await loggedDepths(page, second)], "what the time log holds of the two items").toEqual([
      [{ outcome: "skipped", depth: expect.any(Number) }], [{ outcome: "left", depth: 0 }],
    ]);
    expect(member((await loggedDepths(page, first))[0], "depth"), "the depth logged of the long context").toBeGreaterThanOrEqual(AT_THE_END);
  } finally {
    await end();
  }
  expect(itemWrites(seen), "nothing was written to any item").toEqual([]);
  await takeSelectReports(guard, browserName, 1);
});

// How long the page lets an item's screen stand beside an Inbox that lists nothing before it clears the pane (INBOX_ZERO_CLEAR_MS of src/ui/App.tsx).
const ZERO_CLEAR_MS = 1_500;

// John, 2026-12-03: "When I respond to everything in the inbox and its cleared out, there should be nothing showing in the pane on the right.
// Instead, I keep seeing the last thing displayed there with no way to make it go away." Beside the list, an item's screen that still stands
// once the Inbox has emptied under it gives way to the stream's own route, whose pane is empty (58b301de). As first served the page did that for
// every item's route at an empty Inbox, so that with nothing waiting a row of the Read list, a chat from the Fleet or an item by its link was
// taken from him 1.5 s after he opened it. A screen opened while the Inbox is already empty stands.
//
// The Inbox is emptied for this profile alone, and hera's items are left as they are: from `hidden.on` every item hera serves it is one a
// conductor says, which is no row of the Inbox (J125), the ones the page already holds served again so. The page holds what its syncs'
// events brought and, as a newly paired device, what its read of the open items brought before its first sync (net/sync.ts): both are noted.
test("aScreenOpenedAtAnEmptyInboxStandsAndOneTheInboxEmptiedUnderIsCleared", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: the list beside the item");
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
  const hidden = { on: false }, known = new Map<string, Record<string, unknown>>();
  const theirs = (item: Record<string, unknown>): Record<string, unknown> => ({ ...item, asker: { ...objectOf(item["asker"]), conductor: "director" } });
  const json = (route: Route, status: number, body: unknown): Promise<void> => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  await fresh.route("**/v1/sync*", async (route) => {
    const response = await route.fetch();
    if (!response.ok()) return route.fulfill({ response });
    const sync = objectOf(await response.json()), next = Number(sync["next"]);
    const events = (Array.isArray(sync["events"]) ? sync["events"] as unknown[] : []).map((one) => objectOf(one));
    for (const event of events) if (event["type"] === "item") known.set(String(objectOf(event["data"])["id"]), objectOf(event["data"]));
    if (!hidden.on) return json(route, response.status(), sync);
    const brought = new Set(events.filter((event) => event["type"] === "item").map((event) => String(objectOf(event["data"])["id"])));
    const own = events.map((event) => (event["type"] === "item" ? { ...event, data: theirs(objectOf(event["data"])) } : event));
    const again = [...known.values()].filter((item) => !brought.has(String(item["id"])))
      .map((item, place) => ({ seq: next + 1 + place, at: sync["server_time"], type: "item", data: { ...theirs(item), rev: Number(item["rev"]) + 1, seq: next + 1 + place, context: null } }));
    return json(route, response.status(), { ...sync, events: [...own, ...again] });
  });
  await fresh.route(ofOpenItems, async (route) => {
    const response = await route.fetch();
    if (!response.ok()) return route.fulfill({ response });
    const open = objectOf(await response.json());
    const items = (Array.isArray(open["items"]) ? open["items"] as unknown[] : []).map((one) => (typeof one === "object" && one !== null ? objectOf(one) : one));
    for (const item of items) if (typeof item === "object" && item !== null) known.set(String(objectOf(item)["id"]), objectOf(item));
    return json(route, response.status(), hidden.on ? { ...open, items: items.map((item) => (typeof item === "object" && item !== null ? theirs(objectOf(item)) : item)) } : open);
  });
  await fresh.route("**/v1/items/*", async (route) => {
    if (route.request().method() !== "GET" || !hidden.on) return route.continue();
    const response = await route.fetch();
    if (!response.ok()) return route.fulfill({ response });
    const read = objectOf(await response.json());
    return json(route, response.status(), read["item"] === undefined || read["item"] === null ? read : { ...read, item: theirs(objectOf(read["item"])) });
  });
  const { page } = await pairIn(fresh, uniqueName("zero"));
  await openStream(page);
  const item = page.getByTestId("item"), shown = page.locator('[data-testid="item"][data-item]');
  const id = await openItem(page, "dev-menu");
  const path = new URL(page.url()).pathname;
  expect(path, "the item's own path").toMatch(ITEM_PATH);
  await page.waitForTimeout(HAND_MS);

  // The Inbox empties under the screen, by no press on the item: the pane is cleared, and the path is the stream's.
  // The page asks hera anew when it comes back to the front.
  hidden.on = true;
  await setVisibility(page, "hidden");
  await setVisibility(page, "visible");
  // The Inbox counts no row, and says its word alone (J133). Every row that stood is a row of what was, with no row after it that he could press:
  // so they leave by themselves (98875a4d), and the list reads that nothing waits.
  await expect(page.getByTestId("stream-title")).toHaveText("Inbox", { timeout: ROW_WAIT_MS });
  await expect(page.getByTestId("stream-clear")).toBeVisible();
  await expect(page.getByTestId("row")).toHaveCount(0);
  await expect(page).toHaveURL(STREAM_URL);
  await expect(shown, "no item is shown beside the list").toHaveCount(0);

  // The same item by its link, opened while the Inbox lists nothing: it stands, well past the time the clearing takes.
  await page.goto(path);
  await expect(item).toHaveAttribute("data-item", id, { timeout: ROW_WAIT_MS });
  await expect(page.getByTestId("stream-clear")).toBeVisible({ timeout: ROW_WAIT_MS });
  await page.waitForTimeout(3 * ZERO_CLEAR_MS);
  expect(new URL(page.url()).pathname, "the path, three clearing times on").toBe(path);
  await expect(item).toHaveAttribute("data-item", id);
});

// The name, on a page's window, of the strip's lines as a document drew them, each once, in their order, from its start.
const STRIP_LINES = "inboxE2eStripLines";

// In the page, before any script of its own: every line the strip draws is kept, in order.
function noteStripLines(name: string): void {
  const lines: string[] = [];
  Reflect.set(window, name, lines);
  let last: string | null = null;
  new MutationObserver(() => {
    const now = document.querySelector('[data-testid="strip-line"]')?.textContent ?? null;
    if (now === last) return;
    last = now;
    if (now !== null && now !== "") lines.push(now);
  }).observe(document, { subtree: true, childList: true, characterData: true });
}

// A press in a document's first moments (src/core/app/arrival.ts). Found on the live site on 2026-12-04: a page
// opened by a link to an item, a press on an answer right after, and `Offline: answer it when hera is reachable.`
// on the strip, with hera in reach. A document draws its items from the cache at once and is live only when its
// first sync is in and its stream open; on the fixture that is nearly always before an option takes its first
// press, so here the first sync's answer is kept back, as a long stream over a phone's network keeps it, and the
// press is made at the earliest moment the page takes one: Playwright presses the option as soon as it is drawn
// and takes a press, which is the settle time of its first drawing after the document's start. The dialog is a
// risky item's, whose answer never waits in the outbox: before, the press was refused.
//
// The press waits: the strip says so, `Waiting for hera`, of the answer and its session, with its Undo (the lead's
// ruling of 2026-12-05; until then it stood empty), the bar says nothing of offline, and nothing is sent. Once the
// sync is in the answer goes as any answer goes, under `Answered` with its Undo, and is recorded; and no line of the
// strip ever said Offline, Queued or Sending.
test("aPressInADocumentsFirstMomentsWaitsForThePageAndGoesThrough", async ({ fresh }) => {
  test.setTimeout(WAIT_TEST_MS);
  openForm("dev-permission");
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("early"));
  await openStream(page);
  const id = await openItem(page, "dev-permission");
  const tag = ITEM_PATH.exec(new URL(page.url()).pathname)?.[1] ?? "";
  expect(tag, "the tag in the path of the item's route").not.toBe("");
  const line = page.getByTestId("freshness"), strip = page.getByTestId("strip-line");
  const answers = (): string[] => itemWrites(seen).filter((path) => path.endsWith("/answer"));
  const stripLines = (): Promise<string[]> => page.evaluate((name) => [...(Reflect.get(window, name) as string[])], STRIP_LINES);
  // The strip's line of the answer while its press waits for the page's arrival.
  const WAITING = "Waiting for hera \u00B7 Yes \u00B7 dev-permission";
  expect(answers(), "nothing was answered before the load").toEqual([]);

  // The next document keeps its strip's lines, and its syncs are answered only once `give` is called.
  await page.addInitScript(noteStripLines, STRIP_LINES);
  let give: () => void = () => undefined;
  const given = new Promise<void>((go) => {
    give = go;
  });
  const kept = async (route: Route): Promise<void> => {
    await given;
    await route.continue();
  };
  await page.route("**/v1/sync*", kept);
  try {
    await paced(page);
    // The item's own address, as a notification's link opens it: the press does not wait for the load to end.
    await page.goto("/item/" + tag, { waitUntil: "commit" });
    await option(page, "1").click({ timeout: LIVE_WAIT_MS });
    await expect(line, "the page is on its way to hera, and not live").not.toHaveAttribute("data-state", "live");
    // It waits, well inside its bound: the strip says that it waits, with its Undo, and nothing is sent.
    await expect(strip).toHaveText(WAITING);
    await expect(page.getByTestId("strip-undo")).toBeVisible();
    await page.waitForTimeout(NOTHING_SENT_MS);
    await expect(line).not.toHaveAttribute("data-state", "live");
    expect([await stripLines(), answers()], "the strip's lines and the answers sent while the page was on its way").toEqual([[WAITING], []]);
    await expect(page.getByTestId("bar-offline"), "no line of the page says that an answer made now is made offline").toHaveCount(0);

    // The sync is in: the answer goes, as any answer, and is recorded.
    give();
    await expect(strip).toHaveText("Answered Yes \u00B7 dev-permission", { timeout: LIVE_WAIT_MS });
    await expect(page.getByTestId("strip-undo")).toBeVisible();
    await expect(line).toHaveAttribute("data-state", "live", { timeout: LIVE_WAIT_MS });
    await expect(strip).toHaveText("\u2713 Recorded", { timeout: RECORDED_WAIT_MS });
    await paneHolds("dev-permission", "The fixture tests pass.");
    expect(answers(), "the one answer, to the item pressed").toEqual(["/v1/items/" + id + "/answer"]);
    expect(await stripLines(), "every line the strip drew, from the document's start").toEqual([WAITING, "Answered Yes \u00B7 dev-permission", "\u2713 Recorded"]);
  } finally {
    give();
    await page.unroute("**/v1/sync*", kept);
  }
});
