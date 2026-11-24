// The History end to end (S5.4; the design, section 8 and 7.3; C3.2, C3.3,
// C3.4), against the fixture fleet, in both engines: what left the stream,
// listed by day under hera's own reason, with the day's line; an item that
// leaves while the History is open, which joins it with no read; the search
// of hera, asked once after its pause, whose words stay in the field and in
// the signed request's query and nowhere else, and whose characters are
// signed as they are sent; Mark unread, held with its Undo; Recently
// Answered; a row that opens its item by its tag; the question asked before a
// steward's decision is undone; the rows that stay while hera cannot be
// heard, under the connection's line, which follows the connection at once;
// and the line of a History that was hidden and is shown again with hera out
// of reach, which has no row to show. The undo that hera takes, and types to
// the steward, is the last test of e2e/zz-steward.spec.ts, behind the one
// answer the fleet's steward question is given (the pre-flight ruling F21).
//
// The history is hera's, and the same for every device, so each test makes
// what it reads: a poll declared for dev-prose and answered, a notice of
// dev-limited's marked read, dev-menu's menu answered in its pane. A row's
// reason is held to the bytes that `GET /v1/history` served the page
// (`watch`).
//
// Every test pairs a device of its own. hera gives a device ten pages of
// the history a minute (gateway/agent_inbox/limits.py), a showing of the
// History reads up to five of them while a day is long, as a whole run's is
// by the time it comes to this file, and a search is one more; the tests of
// one device would spend one another's.
//
// What the file types and leaves, in a project. Typed operations: three,
// each an answer to a poll declared for dev-prose, on three devices, with
// `> Keep` typed into dev-prose's pane three times. dev-menu's menu is
// answered once in its pane. A decision's undo is sent once and refused by
// hera, which types nothing. It leaves dev-menu at its prompt with no card,
// no hold on dev-limited, no declared question standing, and the steward's
// question as it found it.
import type { Locator, Page, Route, TestInfo } from "@playwright/test";
import { SEARCH_DEBOUNCE_MS } from "../src/core/history/search";
import { STREAM_IDLE_MS } from "../src/core/net/stream";
import { fixture } from "../test/support/node";
import { expect, LIVE_WAIT_MS, paced, takeLines, test } from "./fixtures";
import { answered, declaredPoll, LIMITED, noNotice, noticeRow, openHistory, PROSE, raiseNotice, toTheStream } from "./support/appPage";
import { ownDevice } from "./support/chat";
import { digestOf, objectOf } from "./support/digest";
import { readEnv } from "./support/env";
import { answerMenuInThePane, openForm, typedIn } from "./support/fleet";
import {
  ACT_WAIT_MS, alter, dump, goOffline, goOnline, HOLD_S, letPass, member, open, openStream, question, RECORDED_WAIT_MS, ROW_WAIT_MS, rowOf, stopClock, takeCutLines,
  waitedOut, WRITE_ID, WRITE_WAIT_MS,
} from "./support/page";
import type { Watched } from "./support/page";

// The session of the fleet whose menu a test answers in its pane, by its title; dev-prose and dev-limited are support/appPage.ts's.
const MENU = "dev-menu";

// hera's lines and the client's (C11), each as it is composed.
const MARKED_UNREAD = "Marked unread \u00B7 " + LIMITED;
const MARK_UNREAD = "Mark unread";
const NOTHING_FOUND = "Nothing found.";
const NO_SUCH_DECISION = "No such decision.";
const NOTHING_TO_SHOW = "Nothing to show while hera is unreachable";
// The day's line (S5.4): the median's parenthesis stands only while the device's own log holds an answer of today's.
const TODAY_LINE = /^Today: \d+ handled \u00B7 \d+ answered( \(median \d+\.\d s\))? \u00B7 \d+ elsewhere \u00B7 \d+ read$/;
const TODAY = "Today";
// The reasons of an answer that John gave himself (C1.5), which are what Recently Answered shows.
const JOHNS_OWN: readonly string[] = ["answered", "answered_text", "answered_chat"];

// The words of the search that leaves nothing behind, the one request they come to, and the word looked for wherever the page keeps anything.
const WORDS = "zebra crossing";
const WORDS_ASKED = "/v1/history?q=zebra%20crossing&limit=200";
const WORD = /zebra/i;
// The words whose characters need encoding, and the query they are signed and sent as.
const ENCODED_WORDS = "fix: 50% of \"tests\" & more";
const ENCODED_QUERY = "q=fix:%2050%25%20of%20%22tests%22%20%26%20more&limit=200";

// The sample `history-decision` as the fleet's own steward would have decided it: under a decision that the steward's
// DECISIONS.md does not hold, so that hera refuses its undo as a decision it does not know (the pre-flight ruling F21).
const DECIDED = "stq:nix-steward:nix-3";
const STEWARD = "dev-steward";
const DECISION = "D-9";
const UNDO_PATH = "/v1/decisions/" + STEWARD + "/" + DECISION + "/undo";
// Every read of the history, the first page, a later one and a search's.
const HISTORY_READS = "**/v1/history*";
// The browser's own line in the console for hera's 404.
const NOT_FOUND_LINE = "Failed to load resource: the server responded with a status of 404 (Not Found)";

// A device with no hold: what it writes takes effect at hera's next tick.
const NO_HOLD = 0;
// A test pairs a device of its own, waits for the fleet more than once, and ends once a pane holds its answer.
const HISTORY_TEST_MS = 300_000;
// How long hera has to record a write that it held for HOLD_S first.
const RECEIPT_WAIT_MS = HOLD_S * 1_000 + RECORDED_WAIT_MS;
// How long after an Undo the History is read again: longer than the hold that was undone.
const AFTER_HOLD_MS = 8_000;
// How long the test looks for a request that must not have gone.
const NOTHING_SENT_MS = 2_000;
// Every call of a browser to hera, the sync and the stream among them, and what each meets while hera is lost:
// what a device without a network has (`goOffline` of support/page.ts, which hides the page besides).
const CALLS = "**/v1/**";
function cut(route: Route): Promise<void> {
  return route.abort("internetdisconnected");
}
// hera gives a device ten pages of the history at once and one more every six seconds (HISTORY_PER_MINUTE and
// HISTORY_BURST of gateway/agent_inbox/limits.py).
const PAGES_AT_ONCE = 10;
const PAGE_EARNED_MS = 6_000;
// How many pages after a showing's own the day's line is read on for, at the most.
const PAGES_ON_MOST = 20;

// The row of the item `id` in the History, and one of its own actions by the client's word for it (`unread`, `chat`, `undo`).
function listed(page: Page, id: string): Locator {
  return page.locator('[data-testid="history-row"][data-item="' + id + '"]');
}
function action(row: Locator, code: string): Locator {
  return row.locator('[data-testid="history-action"][data-action="' + code + '"]');
}

// A press of one of a row's own controls that start a write, as a hand makes it. The list takes a click on such a
// control only from a pointer that has really moved over the row since the row came to its place, and the first
// sight of a pointer is no move (src/core/stream/stillness.ts; HistoryWrites of src/core/history/screen.ts): a
// mouse comes over the row and then to the control; a finger (`touch`, the phone projects) was nowhere before, and
// comes down on the control.
async function press(row: Locator, control: Locator, touch: boolean): Promise<void> {
  if (touch) {
    await control.tap();
    return;
  }
  await row.hover();
  await control.click();
}

// The ids of the items whose rows the History draws now, in the order drawn.
async function drawn(page: Page): Promise<string[]> {
  const ids = await page.getByTestId("history-row").evaluateAll((rows) => rows.map((row) => row.getAttribute("data-item")));
  return ids.map((id) => id ?? "");
}

// The day `Today` of the History: the section under that title.
function today(page: Page): Locator {
  return page.getByTestId("history-day").filter({ has: page.getByTestId("history-day-title").getByText(TODAY, { exact: true }) });
}

// The words a test's declaration asks, each project's and each test's its own.
function askOf(what: string, project: string): string {
  return "Keep the fixture history " + what + " for " + project + "?";
}

// The reason of a notice of the test's own (`raiseNotice` of support/appPage.ts), which no other test gave.
function reasonOf(info: TestInfo): string {
  return "e2e history " + info.project.name + " " + String(Date.now());
}

// The notice of `reason` marked read, by Mark read of its item's menu, which every layout has: hera took the mark.
// The notice's id.
async function readNotice(page: Page, seen: Watched, reason: string): Promise<string> {
  const id = await open(page, noticeRow(page, reason), "notice");
  await page.getByTestId("item-menu").click();
  await page.getByTestId("menu-read").click();
  await expect.poll(() => seen.responses("POST", "/v1/items/" + id + "/read").map((answer) => answer.status), { message: "hera took the mark", timeout: WRITE_WAIT_MS })
    .toEqual([202]);
  return id;
}

// The item `id` as hera's pages of the history served it to the context, in the newest page that holds it;
// undefined while none does.
function served(seen: Watched, id: string): unknown {
  for (const answer of seen.responses("GET", "/v1/history").reverse()) {
    const items: unknown = member(answer.json, "items");
    const found: unknown = (Array.isArray(items) ? items : []).find((one: unknown) => member(one, "id") === id);
    if (found !== undefined) return found;
  }
  return undefined;
}

// The row of the item `id`, once a page of the history that hera served holds the item: the row's reason is the
// served `reason.text`, byte for byte, which is given back.
async function reasonAsServed(row: Locator, seen: Watched, id: string): Promise<string> {
  await expect(row, "the row of " + id).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect.poll(() => served(seen, id) !== undefined, { message: "a page of the history that hera served holds " + id, timeout: ACT_WAIT_MS }).toBe(true);
  const text = member(member(served(seen, id), "reason"), "text");
  expect(typeof text, "the served reason's text").toBe("string");
  expect(await row.getByTestId("history-reason").textContent(), "the row's reason is the served one").toBe(text);
  return String(text);
}

// How many pages of the history the context has asked hera for, a search's among them.
function pagesAsked(seen: Watched): number {
  return seen.paths("GET").filter((path) => path === "/v1/history").length;
}

// The History's own read is over: at least one page was asked for, and every page asked for was answered.
async function historyRead(seen: Watched): Promise<void> {
  await expect.poll(() => pagesAsked(seen) > 0 && seen.responses("GET", "/v1/history").length === pagesAsked(seen),
    { message: "hera answered each page of the history that was asked for", timeout: ACT_WAIT_MS }).toBe(true);
}

// Every read of the history that `page` makes from now on, each as its path and its query, as it was sent; and
// those of them that are a search's, which name a `q`.
function historyAsks(page: Page): { all(): string[]; searches(): string[] } {
  const asked: string[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (request.method() !== "GET" || !URL.canParse(url) || new URL(url).pathname !== "/v1/history") return;
    asked.push(url.slice(new URL(url).origin.length));
  });
  return { all: () => [...asked], searches: () => asked.filter((one) => /[?&]q=/.test(one)) };
}

// The day's line stands once the pages read reach before today's start, or hera has no page after them (S5.4).
// On a day longer than a showing reads by itself, the control for the page after is brought into view, as John's
// scroll brings it, at which it asks for that page by itself: once for each page that hera's pace for the device
// has earned back, until the line stands or hera has no page left.
async function untilTheDayIsWhole(page: Page): Promise<void> {
  const line = page.getByTestId("history-today"), more = page.getByTestId("history-more");
  for (let pages = 0; pages < PAGES_ON_MOST && (await line.count()) === 0 && (await more.count()) > 0; pages += 1) {
    await page.waitForTimeout(PAGE_EARNED_MS);
    if ((await line.count()) === 0) await more.evaluateAll((controls) => { controls[0]?.scrollIntoView(); });
  }
}

// The sample `history-decision`, a steward's question that John answered and the steward decided, as an item of
// the fleet's own steward under the decision DECISION, with the digest that is that version's own.
async function decidedSample(): Promise<Record<string, unknown>> {
  const sample = objectOf(JSON.parse(fixture("history-decision")));
  const answer = objectOf(sample["answer"]);
  const item = {
    ...sample,
    asker: { ...objectOf(sample["asker"]), title: STEWARD, conductor: STEWARD, steward: STEWARD },
    reason: { ...objectOf(sample["reason"]), text: "Answered A \u00B7 " + DECISION },
    answer: { ...answer, decision: DECISION, receipt: { ...objectOf(answer["receipt"]), text: "\u2713 Applied \u00B7 " + DECISION } },
  };
  return { ...item, display_digest: await digestOf({ item }) };
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("whatLeftTheStreamIsListedByDayWithHerasReason", async ({ fresh }, info) => {
  test.setTimeout(HISTORY_TEST_MS);
  const reason = reasonOf(info);
  const poll = declaredPoll(askOf("days", info.project.name));
  raiseNotice(reason);
  try {
    const { page, seen } = await ownDevice(fresh, NO_HOLD);
    const typed = typedIn(PROSE);
    // The notice first: hera applies what it took in the order it took it, so the notice has left the stream by
    // the time the poll's answer is recorded, and the page of the history that is read after it holds both.
    const notice = await readNotice(page, seen, reason);
    await toTheStream(page);
    await answered(page, poll, typed, RECEIPT_WAIT_MS);

    // Under Today, each with the reason that hera's page served for it.
    await openHistory(page);
    expect(await reasonAsServed(today(page).locator(listed(page, poll)), seen, poll)).toMatch(/^Answered A \u00B7 \d+ s$/);
    await reasonAsServed(today(page).locator(listed(page, notice)), seen, notice);
    // And the day so far, once the pages reach its start.
    await untilTheDayIsWhole(page);
    await expect(page.getByTestId("history-today")).toHaveText(TODAY_LINE);
  } finally {
    noNotice();
  }
});

test("anItemThatLeavesWhileTheHistoryIsOpenJoinsIt", async ({ fresh }, info) => {
  test.setTimeout(HISTORY_TEST_MS);
  const poll = declaredPoll(askOf("open", info.project.name));
  const { page, seen } = await ownDevice(fresh, NO_HOLD);
  const typed = typedIn(PROSE);
  await expect(rowOf(page, poll)).toBeVisible({ timeout: ROW_WAIT_MS });

  // The History in front, read, and without the poll, which is still in the stream.
  await openHistory(page);
  await historyRead(seen);
  await expect(listed(page, poll)).toHaveCount(0);

  // The poll answered in a second page of the same browser, while the History stands in the first.
  const second = await fresh.newPage();
  await openStream(second);
  await historyRead(seen);
  const pages = pagesAsked(seen);
  await answered(second, poll, typed, RECEIPT_WAIT_MS);

  // Its row joins the History, under Today, by what the page's own stream brought: no page of the history was asked for.
  const row = today(page).locator(listed(page, poll));
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(row.getByTestId("history-reason")).toHaveText(/^Answered A \u00B7 \d+ s$/);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(pagesAsked(seen), "the pages of the history asked for, as before the answer").toBe(pages);
  await expect(page.getByTestId("history")).toBeVisible();
});

test("aSearchAsksHeraOnceAndItsWordsAreInNoUrlTitleStateOrStore", async ({ fresh }) => {
  test.setTimeout(HISTORY_TEST_MS);
  // The clock is the test's own from before the first page of the profile: the search's pause is the page's timer.
  await fresh.clock.install();
  const { page, seen } = await ownDevice(fresh, NO_HOLD);
  const asks = historyAsks(page);
  await openHistory(page);
  await historyRead(seen);
  const field = page.getByTestId("history-search");

  // The words typed key by key, under a clock that stands: none of the page's timers runs but as the test moves it.
  await stopClock(page);
  await field.pressSequentially(WORDS);
  await expect(field).toHaveValue(WORDS);
  // One millisecond short of the pause after the last key, nothing was asked, for the words or for any part of them.
  await letPass(page, SEARCH_DEBOUNCE_MS - 1);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(asks.searches(), "the searches asked for inside the pause").toEqual([]);
  // At the pause's end, one request, for the words.
  await letPass(page, 1);
  await expect.poll(() => asks.searches(), { timeout: WRITE_WAIT_MS }).toEqual([WORDS_ASKED]);
  await page.clock.resume();
  await expect(page.getByTestId("history-nothing")).toHaveText(NOTHING_FOUND, { timeout: WRITE_WAIT_MS });
  await expect(field).toHaveValue(WORDS);

  // The words are in the field and in that request, and nowhere that outlives the screen (P9; the design, 7.3).
  const kept = await page.evaluate(() => ({ href: location.href, title: document.title, state: JSON.stringify(history.state) }));
  expect(kept.href, "location.href").not.toMatch(WORD);
  expect(kept.title, "document.title").not.toMatch(WORD);
  expect(kept.state, "history.state").not.toMatch(WORD);
  expect(await dump(page), "everything the page keeps").not.toMatch(WORD);

  // After a reload the field is empty, and nothing is searched for. The second showing reads as many pages as
  // the first: where the two and the search are more than hera gives a device at once, the rest is waited for.
  const asked = asks.all().length, owed = 2 * (asked - 1) + 2 - PAGES_AT_ONCE;
  if (owed > 0) await page.waitForTimeout(owed * PAGE_EARNED_MS);
  await paced(page);
  await page.reload();
  await expect(page.getByTestId("history")).toBeVisible({ timeout: LIVE_WAIT_MS });
  await expect(field).toHaveValue("");
  await expect.poll(() => asks.all().length, { message: "the History reads its pages again", timeout: LIVE_WAIT_MS }).toBeGreaterThan(asked);
  await historyRead(seen);
  await waitedOut(page, SEARCH_DEBOUNCE_MS);
  expect(asks.searches(), "the one search, and none after the reload").toEqual([WORDS_ASKED]);
  await expect(page.getByTestId("history-nothing")).toHaveCount(0);
});

test("aSearchWhoseCharactersNeedEncodingIsSignedAsSent", async ({ fresh }) => {
  test.setTimeout(HISTORY_TEST_MS);
  const { page, seen } = await ownDevice(fresh, NO_HOLD);
  const asks = historyAsks(page);
  await openHistory(page);
  await historyRead(seen);

  // hera answers a request only where its signature is of the query as it arrived (C4): 200 says that the page
  // signed what it sent.
  const answer = page.waitForResponse((one) => one.request().method() === "GET" && /\/v1\/history\?q=/.test(one.url()), { timeout: WRITE_WAIT_MS });
  await page.getByTestId("history-search").fill(ENCODED_WORDS);
  expect((await answer).status(), "hera's answer to the search").toBe(200);
  expect(asks.searches()).toEqual(["/v1/history?" + ENCODED_QUERY]);
  await expect(page.getByTestId("history-progress")).toHaveCount(0);
  await expect(page.getByTestId("history-search-line")).toHaveCount(0);
});

test("markUnreadPutsTheItemBackInItsRun", async ({ fresh }, info) => {
  test.setTimeout(HISTORY_TEST_MS);
  const reason = reasonOf(info);
  raiseNotice(reason);
  try {
    const { page, seen } = await ownDevice(fresh, HOLD_S);
    const line = page.getByTestId("strip-line"), undo = page.getByTestId("strip-undo"), touch = info.project.name.endsWith("-phone");
    await expect(noticeRow(page, reason)).toBeVisible({ timeout: ROW_WAIT_MS });
    const run = await noticeRow(page, reason).getAttribute("data-run");
    const notice = await readNotice(page, seen, reason);
    const marks = "/v1/items/" + notice + "/read";

    // Once its hold has passed the notice is in the History, which offers Mark unread on it.
    await openHistory(page);
    const row = listed(page, notice), unread = action(row, "unread");
    await expect(row).toBeVisible({ timeout: RECEIPT_WAIT_MS });
    await expect(unread).toHaveText(MARK_UNREAD);

    // Mark unread, and its Undo within the hold: hera cancels the hold, and the row stays where it was.
    await press(row, unread, touch);
    await expect(line).toHaveText(MARKED_UNREAD);
    await expect(undo).toBeVisible();
    await expect.poll(() => seen.responses("POST", marks).map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202, 202]);
    expect(seen.bodies("POST", marks)[1]).toEqual({ read: false, reason: null, hold_ms: HOLD_S * 1_000, write_id: expect.stringMatching(WRITE_ID) });
    const hold = String(member(seen.responses("POST", marks)[1]?.json, "hold_id"));
    await undo.click();
    await expect.poll(() => seen.responses("DELETE", "/v1/holds/" + hold), { timeout: WRITE_WAIT_MS })
      .toEqual([{ status: 200, json: expect.objectContaining({ state: "cancelled", target: notice }) }]);
    await page.waitForTimeout(AFTER_HOLD_MS);
    await expect(row).toBeVisible();
    await expect(unread).toBeEnabled();
    await toTheStream(page);
    await expect(rowOf(page, notice), "the notice whose Mark unread was undone is in no stream").toHaveCount(0);

    // Mark unread, left to its hold: the row leaves the History, and the notice is back in the stream, in its run.
    await openHistory(page);
    await press(row, unread, touch);
    await expect(line).toHaveText(MARKED_UNREAD);
    await expect(undo).toBeVisible();
    await expect(row).toHaveCount(0, { timeout: RECEIPT_WAIT_MS });
    expect(seen.responses("POST", marks).map((answer) => answer.status), "the mark, and the two Mark unread").toEqual([202, 202, 202]);
    await toTheStream(page);
    await expect(rowOf(page, notice)).toBeVisible({ timeout: ROW_WAIT_MS });
    expect(await rowOf(page, notice).getAttribute("data-run"), "the run the notice stood in before it was read").toBe(run);
  } finally {
    noNotice();
  }
});

test("recentlyAnsweredKeepsHisOwnAnswers", async ({ fresh }, info) => {
  test.setTimeout(HISTORY_TEST_MS);
  const reason = reasonOf(info);
  const poll = declaredPoll(askOf("answers", info.project.name));
  raiseNotice(reason);
  openForm(MENU);
  try {
    const { page, seen } = await ownDevice(fresh, NO_HOLD);
    const typed = typedIn(PROSE);
    // dev-menu's menu, by its card's id, and the notice read.
    const card = question(page, MENU);
    await expect(card).toBeVisible({ timeout: ROW_WAIT_MS });
    const menu = (await card.getAttribute("data-item")) ?? "";
    const notice = await readNotice(page, seen, reason);
    await toTheStream(page);
    // The menu answered in its pane, where John's own device answers nothing: its card leaves.
    await answerMenuInThePane();
    await expect(rowOf(page, menu), "the card of the menu answered in its pane has left").toHaveCount(0, { timeout: ROW_WAIT_MS });
    // And the poll answered by this device.
    await answered(page, poll, typed, RECEIPT_WAIT_MS);

    // The History lists the three.
    await openHistory(page);
    const recent = page.getByTestId("history-recent");
    for (const id of [poll, notice, menu]) await expect(listed(page, id), "the row of " + id).toBeVisible({ timeout: ROW_WAIT_MS });
    await historyRead(seen);
    await expect(recent).toHaveAttribute("aria-pressed", "false");

    // Recently Answered: of the three the poll alone, and no row but of an answer that John gave himself.
    await recent.click();
    await expect(recent).toHaveAttribute("aria-pressed", "true");
    await expect(listed(page, notice)).toHaveCount(0);
    await expect(listed(page, menu)).toHaveCount(0);
    await expect(listed(page, poll)).toBeVisible();
    // Each row drawn is held to the reason that hera's page served for its item; a page is noted a moment after it is drawn.
    const notHisOwn = async (): Promise<string[]> => (await drawn(page)).filter((id) => {
      const code = member(member(served(seen, id), "reason"), "code");
      return typeof code !== "string" || !JOHNS_OWN.includes(code);
    });
    await expect.poll(notHisOwn, { message: "the rows that are no answer of John's own", timeout: ACT_WAIT_MS }).toEqual([]);
    expect(await drawn(page)).toContain(poll);

    // Turned off, the three are back.
    await recent.click();
    await expect(recent).toHaveAttribute("aria-pressed", "false");
    for (const id of [poll, notice, menu]) await expect(listed(page, id), "the row of " + id).toBeVisible();
  } finally {
    noNotice();
  }
});

test("aRowOpensItsItemByItsTagAndBackReturns", async ({ fresh }, info) => {
  test.setTimeout(HISTORY_TEST_MS);
  const reason = reasonOf(info);
  raiseNotice(reason);
  try {
    const { page, seen } = await ownDevice(fresh, NO_HOLD);
    const notice = await readNotice(page, seen, reason);
    await openHistory(page);
    const row = listed(page, notice), item = page.getByTestId("item");
    await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
    const read = (await row.getByTestId("history-reason").textContent()) ?? "";

    // The row's own control: the item's screen at the path of its tag, on the bar of an item that has left the stream.
    await row.getByTestId("row-open").click();
    await expect(item).toHaveAttribute("data-item", notice);
    const path = new URL(page.url()).pathname;
    expect(path).toMatch(/^\/item\/[0-9a-f]{16}$/);
    await expect(item).toHaveAttribute("data-bar", "resolved", { timeout: LIVE_WAIT_MS });
    await expect(page.getByTestId("bar-line")).toHaveText(read);
    // The tag is the item's own, as hera serves it.
    await expect.poll(() => seen.responses("GET", "/v1/items/" + notice).length, { message: "the item was read whole", timeout: ACT_WAIT_MS }).toBeGreaterThan(0);
    expect(path).toBe("/item/" + String(member(member(seen.responses("GET", "/v1/items/" + notice).at(-1)?.json, "item"), "tag")));

    // The browser's Back shows the History again, with the row.
    await page.goBack();
    await expect(page.getByTestId("history")).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/history");
    await expect(item).toHaveCount(0);
    await expect(row).toBeVisible();
  } finally {
    noNotice();
  }
});

test("theDecisionsUndoAsksFirstAndSendsOnlyAfterTheAnswer", async ({ fresh, guard }, info) => {
  test.setTimeout(HISTORY_TEST_MS);
  const touch = info.project.name.endsWith("-phone");
  const { page, seen } = await ownDevice(fresh, HOLD_S);
  // The sample is the first item of each page of the history that hera serves the page.
  const decided = await decidedSample();
  await alter(page, HISTORY_READS, (answer) => {
    const heras = objectOf(answer), items: unknown = heras["items"];
    return { ...heras, items: [decided, ...(Array.isArray(items) ? items : [])] };
  });
  const undone = (): string[] => seen.paths("POST").filter((path) => path.startsWith("/v1/decisions/"));
  await openHistory(page);
  const row = listed(page, DECIDED), undo = action(row, "undo");
  const asked = page.getByTestId("history-confirm-question"), confirm = page.getByTestId("history-confirm-undo");
  await expect(row).toBeVisible({ timeout: ACT_WAIT_MS });
  await expect(undo).toHaveText("Undo " + DECISION);

  // The undo asks first, by the decision's own id, and Cancel sends nothing.
  await press(row, undo, touch);
  await expect(asked).toHaveText("Confirm: undo decision " + DECISION + ".");
  await expect(confirm).toHaveText("Undo " + DECISION);
  await page.getByTestId("history-confirm-cancel").click();
  await expect(asked).toHaveCount(0);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(undone(), "Cancel undid nothing").toEqual([]);

  // Confirmed, it is sent once, confirmed and under the device's hold; hera, whose steward made no such decision, refuses it, and the strip reads her line.
  await press(row, undo, touch);
  await expect(asked).toHaveText("Confirm: undo decision " + DECISION + ".");
  await confirm.click();
  await expect.poll(() => seen.responses("POST", UNDO_PATH), { timeout: WRITE_WAIT_MS })
    .toEqual([{ status: 404, json: expect.objectContaining({ error: expect.objectContaining({ code: "unknown_decision", reason: NO_SUCH_DECISION }) }) }]);
  expect(seen.bodies("POST", UNDO_PATH)).toEqual([{ confirmed: true, hold_ms: HOLD_S * 1_000, write_id: expect.stringMatching(WRITE_ID) }]);
  expect(undone()).toEqual([UNDO_PATH]);
  await expect(page.getByTestId("strip-line")).toHaveText(NO_SUCH_DECISION);
  await expect(asked).toHaveCount(0);
  // hera's 404 is the test's own doing.
  await expect.poll(() => guard.console, "the browser's line for hera's 404").toContain(NOT_FOUND_LINE);
  expect(takeLines(guard, NOT_FOUND_LINE)).toBe(1);
});

test("offlineItKeepsItsRowsAndSaysSo", async ({ fresh, guard }, info) => {
  test.setTimeout(HISTORY_TEST_MS);
  const reason = reasonOf(info);
  raiseNotice(reason);
  try {
    // The clock is the test's own from before the first page of the profile: the stream's 45 s are the page's timer.
    await fresh.clock.install();
    const { page, seen } = await ownDevice(fresh, NO_HOLD);
    const notice = await readNotice(page, seen, reason);
    await openHistory(page);
    await expect(listed(page, notice)).toBeVisible({ timeout: ROW_WAIT_MS });
    await historyRead(seen);
    const line = page.getByTestId("history-line");
    await expect(line).toHaveCount(0);
    const rows = await drawn(page), pages = pagesAsked(seen);

    // hera is lost while the History is in front, as on a phone that loses its network with the page still shown:
    // every call fails as it does without a network, and the open stream, which a route reaches no more, is given
    // up by the page itself once its 45 s with no byte have passed, here by the page's clock. The page is not
    // told that it is hidden, which would purge what the History holds (the design, 7.3).
    await fresh.route(CALLS, cut);
    try {
      await page.clock.fastForward(STREAM_IDLE_MS);
      await expect(page.getByTestId("freshness")).toHaveText(/^Offline/, { timeout: LIVE_WAIT_MS });
      // The History's own line follows the connection at once, with no tick of a minute between: the page's clock
      // is stopped as soon as the freshness line reads Offline, so that no minute begins while the line is looked
      // for (the History composes its lines anew at the first tick of each, `tick` of src/core/app/session.ts, and
      // with the clock running one would fall inside the wait in one run of three). The rows stand under the
      // connection's line, and no page was asked for.
      await stopClock(page);
      await expect(line).toHaveText(/^Offline/, { timeout: ACT_WAIT_MS });
      expect(await drawn(page), "the rows of the History, as before hera was lost").toEqual(rows);
      expect(pagesAsked(seen), "the pages of the history asked for, as before hera was lost").toBe(pages);
    } finally {
      // The clock runs again; and hera takes a signature made within 60 s of its own clock: the page's is set back
      // to now before it is heard again.
      await page.clock.resume();
      await page.clock.setSystemTime(Date.now());
      await fresh.unroute(CALLS, cut);
    }
    await goOnline(page);
    await expect(line).toHaveCount(0, { timeout: LIVE_WAIT_MS });
    expect(await drawn(page), "the rows of the History, once hera is heard again").toEqual(expect.arrayContaining(rows));
  } finally {
    noNotice();
  }
  // What the engine wrote of the requests that were cut is the test's own doing.
  takeCutLines(guard);
});

test("hiddenAndShownAgainOfflineItSaysNothingToShow", async ({ fresh, guard }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: a phone that was put away, and is taken out with no network");
  test.setTimeout(HISTORY_TEST_MS);
  const reason = reasonOf(info);
  raiseNotice(reason);
  try {
    // The clock is the test's own from before the first page of the profile: it is stopped while the line is looked for.
    await fresh.clock.install();
    const { page, seen } = await ownDevice(fresh, NO_HOLD);
    const notice = await readNotice(page, seen, reason);
    // The History in front, live, with the notice's row.
    await openHistory(page);
    const row = listed(page, notice), line = page.getByTestId("history-line");
    await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
    await historyRead(seen);
    await expect(page.getByTestId("freshness")).toHaveAttribute("data-state", "live");
    await expect(line).toHaveCount(0);
    const pages = pagesAsked(seen);

    // The page is hidden, which purges what the History holds (the design, 7.3); hera is lost; and the page is
    // shown (`goOffline`, which cuts every call, tells the page that it is hidden and then that it is shown, and
    // awaits the freshness line's Offline). The History has no row to show and reads none, and says so at once:
    // the page's clock is stopped as soon as the freshness line reads Offline, so that no minute begins while the
    // line is looked for, at whose first tick the History would compose its lines anew whatever came before.
    await goOffline(page);
    try {
      await stopClock(page);
      await expect(page.getByTestId("history")).toBeVisible();
      await expect(line).toHaveText(NOTHING_TO_SHOW, { timeout: ACT_WAIT_MS });
      await expect(page.getByTestId("history-row")).toHaveCount(0);
      expect(pagesAsked(seen), "the pages of the history asked for, as before the page was hidden").toBe(pages);
    } finally {
      await page.clock.resume();
    }

    // hera is heard again: the line is gone once the page is live, and the History's read, which was owed, brings the rows back.
    await goOnline(page);
    await expect(line).toHaveCount(0, { timeout: LIVE_WAIT_MS });
    await expect(row).toBeVisible({ timeout: LIVE_WAIT_MS });
  } finally {
    noNotice();
  }
  // What the engine wrote of the requests that were cut is the test's own doing.
  takeCutLines(guard);
});
