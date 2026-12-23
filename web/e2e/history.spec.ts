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
// the line of a History that was hidden and is shown again with hera out
// of reach, which has no row to show; a device that never ran, which reads
// hera's open items and walks none of her log, and whose History draws her
// newest entries first, of the last three days, whatever its sync is doing
// (John's word of 2026-12-14); and the search that is kept while a
// screen pushed from the History is in front (John's decision J53): Back
// from a result returns to the same words, results, selected row and scroll
// place, with nothing asked of hera, and a hidden page or a History left by
// the navigation keeps none of it; a chat that a row's own Chat opened is
// such a screen too. And what W7's Task 40 holds beside them: a hurried
// second press on the question that `Undo D-n` opens, which undoes nothing;
// and the row of a chat that was put down by Done for now, which reads
// hera's own words with the time in them. The undo that hera takes, and
// types to the steward, is the last test of e2e/zz-steward.spec.ts, behind
// the one answer the fleet's steward question is given (the pre-flight
// ruling F21).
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
// What the file types and leaves, in a project. Typed operations: four,
// each an answer to a poll declared for dev-prose, on four devices, with
// `> Keep` typed into dev-prose's pane four times. dev-menu's menu is
// answered once in its pane. A decision's undo is sent twice, on two
// devices, and refused by hera each time, which types nothing. dev-prose
// says two questions of its own with no prompt before them, and its chat is
// put down by Done for now between the two: the second brings it back. It
// leaves dev-menu at its prompt with no card, no hold on dev-limited, no
// declared question standing, dev-prose's chat in the stream with the
// session's second question its newest message, and the steward's question
// as it found it.
import type { Locator, Page, Route, TestInfo } from "@playwright/test";
import { SEARCH_DEBOUNCE_MS } from "../src/core/history/search";
import { STREAM_IDLE_MS } from "../src/core/net/stream";
import { fixture } from "../test/support/node";
import { expect, historyPaced, LIVE_WAIT_MS, NOT_FOUND_LINE, paced, takeLines, test } from "./fixtures";
import { answered, declaredPoll, KEEP, LIMITED, noNotice, noticeRow, openHistory, PROSE, raiseNotice, syncNow, toTheStream } from "./support/appPage";
import { chatRow, openChat, ownDevice } from "./support/chat";
import { digestOf, objectOf } from "./support/digest";
import { readEnv } from "./support/env";
import { answerMenuInThePane, later, openForm, scan, typedIn } from "./support/fleet";
import {
  ACT_WAIT_MS, alter, dump, FRAMES_MS, goOffline, goOnline, HOLD_S, letPass, member, middleOf, ofOpenItems, open, openStream, question, RECORDED_WAIT_MS, ROW_WAIT_MS, rowOf, SETTLE_MS,
  setVisibility, stopClock, takeCutLines, waitedOut, WRITE_ID, WRITE_WAIT_MS,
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

// The words of the search that is kept while a screen pushed from the History is in front (J53), the one request they
// come to, and the word looked for wherever the page keeps anything and in every request it makes. No item of the fleet
// holds them: what the search lists is what a test joins to hera's answer.
const KEPT_WORDS = "quagga foal";
const KEPT_ASKED = "/v1/history?q=quagga%20foal&limit=200";
const KEPT_WORD = /quagga/i;
// Every search of the history, whatever its words, and no read of its pages.
const SEARCHES = "**/v1/history?q=*";
// The wire sample that the rows joined to a search's answer are made of, how many of them there are, and the number
// that their ids, tags and dedupe keys are counted from, which no other row of a run is made under.
const JOINED_SAMPLE = "history-read";
const JOINED_ROWS = 60;
const JOINED_FROM = 0x4800_0000;
// How far the scroller may stand from where it stood, in CSS pixels, and still be at the same place.
const SAME_PLACE_PX = 2;

// The sample `history-decision` as the fleet's own steward would have decided it: under a decision that the steward's
// DECISIONS.md does not hold, so that hera refuses its undo as a decision it does not know (the pre-flight ruling F21).
const DECIDED = "stq:nix-steward:nix-3";
const STEWARD = "dev-steward";
const DECISION = "D-9";
const UNDO_PATH = "/v1/decisions/" + STEWARD + "/" + DECISION + "/undo";
// Every read of the history, the first page, a later one and a search's.
const HISTORY_READS = "**/v1/history*";
// How long after a press a hurried second one follows it, by the page's clock: inside the settle time of what the
// first press opened (SETTLE_MS), and long enough for the page to have drawn it.
const DOUBLE_PRESS_MS = 150;

// hera's reason for a chat that was put down (C1.5 `done_for_now`): its words, and the time of it as hera's clock reads it.
const DONE_FOR_NOW = /^Done for now \d\d:\d\d$/;
const DONE_CODE = "done_for_now";
// The kind a chat's row reads (C11), and the name of a row's Chat (C11.6).
const CHAT_KIND = "CHAT";
const CHAT = "Chat";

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
// How far back the list of Read reaches (HISTORY_REACH_MS of src/core/history/model.ts): 72 hours; and how far the
// bound that a read names may stand from 72 hours before the test's own clock, the page's clock being the machine's.
const REACH_MS = 72 * 3_600_000;
const CLOCKS_APART_MS = 120_000;
// Every sync of a page, whatever its query.
const SYNCS = "**/v1/sync*";
// The entry from before the three days that a test joins to hera's pages: the number its id, its tag and its dedupe
// key are made of, which no other row of a run is made under, and how long ago it is said to have left the stream.
const OLD_ENTRY = 0x4900_0000;
const OLD_ENTRY_AGE_MS = 4 * 86_400_000;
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

// A press at the middle of `control`, brought into view first, whatever state it is drawn in, disabled too: a
// finger's tap on a phone (`touch`), and a mouse's click elsewhere, which moves there first.
async function pressAt(page: Page, control: Locator, touch: boolean): Promise<void> {
  await control.scrollIntoViewIfNeeded();
  const at = await middleOf(control);
  if (touch) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
}

// `control` is drawn waiting: disabled, and saying that it is busy.
async function drawnWaiting(control: Locator, when: string): Promise<void> {
  await expect(control, when).toBeDisabled();
  await expect(control, when).toHaveAttribute("aria-busy", "true");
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

// hera's line `text` of an answer of John's own from the app, `Answered <key> \u00B7 <secs> s`, as a row of Read says it
// (the lead's word of 2026-12-04; `answerSaid` of src/core/history/days.ts): the option by its label `said`, in the
// key's place, and her time after it as she sent it. A line that is not of that form is given back as it is.
function withTheLabel(text: string, said: string): string {
  return text.replace(/^Answered \S+ \u00B7 (?=\d+ s$)/, () => "Answered: " + said + " \u00B7 ");
}

// The row of the item `id`, once a page of the history that hera served holds the item: the row's reason is the
// served `reason.text`, byte for byte, which is given back; and, where `said` is the label of the option that an
// answer of John's own took, that text with the label in its key's place (`withTheLabel`).
async function reasonAsServed(row: Locator, seen: Watched, id: string, said: string | null = null): Promise<string> {
  await expect(row, "the row of " + id).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect.poll(() => served(seen, id) !== undefined, { message: "a page of the history that hera served holds " + id, timeout: ACT_WAIT_MS }).toBe(true);
  const text = member(member(served(seen, id), "reason"), "text");
  expect(typeof text, "the served reason's text").toBe("string");
  expect(await row.getByTestId("history-reason").textContent(), "the row's reason is the served one" + (said === null ? "" : ", with the label of what he answered"))
    .toBe(said === null ? text : withTheLabel(String(text), said));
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
// the fleet's own steward under the decision DECISION, with the digest that is that version's own. It left the
// stream now: the sample's own day is weeks back, and Read lists the last three days (HISTORY_REACH_MS of
// src/core/history/model.ts).
async function decidedSample(): Promise<Record<string, unknown>> {
  const sample = objectOf(JSON.parse(fixture("history-decision")));
  const answer = objectOf(sample["answer"]);
  const item = {
    ...sample,
    asker: { ...objectOf(sample["asker"]), title: STEWARD, conductor: STEWARD, steward: STEWARD },
    reason: { ...objectOf(sample["reason"]), text: "Answered A \u00B7 " + DECISION, at: new Date().toISOString() },
    answer: { ...answer, decision: DECISION, receipt: { ...objectOf(answer["receipt"]), text: "\u2713 Applied \u00B7 " + DECISION } },
  };
  return { ...item, display_digest: await digestOf({ item }) };
}

// Every request that `page` makes from now on whose address holds `word`, its query with it, each as its path and
// its query, as it was sent.
function requestsNaming(page: Page, word: RegExp): () => string[] {
  const named: string[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (word.test(url)) named.push(URL.canParse(url) ? url.slice(new URL(url).origin.length) : url);
  });
  return () => [...named];
}

// From now on hera's answer to each search of `page` is joined by rows (`alter`), so that a search lists more than
// its pane shows: JOINED_ROWS items of the wire sample `history-read`'s form, each with an id, a tag and a dedupe key
// of its own and the digest that is its own, and, where `among` is an item as a page of the history served it,
// that item in their middle: half of the rows left the stream in the milliseconds after it did, and half in those
// before, so that the list, newest first, draws it low. With no such item the rows left the stream a moment ago.
// hera holds none of the rows, so a test opens none of them. The ids of the rows, in the order they were made.
async function joinedSearch(page: Page, among: unknown): Promise<string[]> {
  const sample = objectOf(JSON.parse(fixture(JOINED_SAMPLE)));
  const left = among === null ? Date.now() - 1_000 : Date.parse(String(member(member(among, "reason"), "at")));
  const rows = await Promise.all(Array.from({ length: JOINED_ROWS }, async (_, place) => {
    const number = (JOINED_FROM + place).toString(16), ahead = JOINED_ROWS / 2 - place;
    const item = {
      ...sample, id: "page:" + number.padStart(32, "0"), tag: number.padStart(16, "0"),
      native: { ...objectOf(sample["native"]), dedupe_key: number.padStart(64, "0") },
      reason: { ...objectOf(sample["reason"]), at: new Date(left + (ahead > 0 ? ahead : ahead - 1)).toISOString() },
    };
    return { ...item, display_digest: await digestOf({ item }) };
  }));
  await alter(page, SEARCHES, (answer) => {
    const heras = objectOf(answer), items: unknown = heras["items"];
    return { ...heras, items: [...(Array.isArray(items) ? items : []), ...rows, ...(among === null ? [] : [among])] };
  });
  return rows.map((row) => row.id);
}

// How far the scroller of the History's list is scrolled, in CSS pixels; and the scroller's whole measure: that
// offset, the furthest it can be scrolled, and how many times its pane's height what it holds is.
function scrolledTo(page: Page): Promise<number> {
  return page.getByTestId("history").evaluate((list) => list.closest(".scroll")?.scrollTop ?? -1);
}
function scrollerOf(page: Page): Promise<{ offset: number; end: number; panes: number }> {
  return page.getByTestId("history").evaluate((list) => {
    const scroller = list.closest(".scroll");
    if (scroller === null || scroller.clientHeight === 0) return { offset: -1, end: 0, panes: 0 };
    return { offset: scroller.scrollTop, end: scroller.scrollHeight - scroller.clientHeight, panes: scroller.scrollHeight / scroller.clientHeight };
  });
}

// What the page keeps and shows of itself outside its screen (`dump`), with `history.state` as the page itself reads it.
async function keptOutsideTheScreen(page: Page): Promise<string> {
  return (await dump(page)) + (await page.evaluate(() => JSON.stringify(history.state)));
}

// The History of `page`, read, with KEPT_WORDS typed into its search and found: a list of at least twice its pane's
// height (`joinedSearch`), in which the row of the item `among` stands low, and is brought to the middle of the
// pane, as John's scroll brings it. `among` is an item that hera's pages of the history hold, or null for a search
// of the joined rows alone, the middle one of which is then the row brought into view. That row; the ids of the rows
// drawn, in their order; those of the joined rows; and where the scroller stands, which is neither its top nor its end.
async function searchedLow(page: Page, seen: Watched, among: string | null): Promise<{ row: Locator; rows: string[]; joined: string[]; offset: number }> {
  await openHistory(page);
  await historyRead(seen);
  if (among !== null) await expect.poll(() => served(seen, among) !== undefined, { message: "a page of the history that hera served holds " + among, timeout: ACT_WAIT_MS }).toBe(true);
  const joined = await joinedSearch(page, among === null ? null : served(seen, among));
  const low = among ?? joined[JOINED_ROWS / 2] ?? "", row = listed(page, low), field = page.getByTestId("history-search");
  await field.fill(KEPT_WORDS);
  await expect(row, "the search's results, hera's answer and the rows joined to it").toBeAttached({ timeout: WRITE_WAIT_MS });
  await expect(field).toHaveValue(KEPT_WORDS);
  const rows = await drawn(page);
  expect(rows, "the rows of the search: the joined ones" + (among === null ? "" : ", and the item among them")).toHaveLength(JOINED_ROWS + (among === null ? 0 : 1));
  expect((await scrollerOf(page)).panes, "the list is at least twice its pane's height").toBeGreaterThanOrEqual(2);
  await row.evaluate((drawnRow) => { drawnRow.scrollIntoView({ block: "center" }); });
  await expect(row).toBeInViewport();
  const { offset, end } = await scrollerOf(page);
  expect(offset, "the list is scrolled from its top").toBeGreaterThan(SAME_PLACE_PX);
  expect(offset, "and short of its end, at " + String(end)).toBeLessThan(end - SAME_PLACE_PX);
  return { row, rows, joined, offset };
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

    // Under Today, each with the reason that hera's page served for it: the notice's as she sent it, and the poll's, which she sent as `Answered A \u00B7 3 s`,
    // with the label of A in the letter's place and her time after it, `Answered: Keep \u00B7 3 s`.
    await openHistory(page);
    const pollRow = today(page).locator(listed(page, poll));
    expect(await reasonAsServed(pollRow, seen, poll, KEEP)).toMatch(/^Answered A \u00B7 \d+ s$/);
    await expect(pollRow.getByTestId("history-reason")).toHaveText(/^Answered: Keep \u00B7 \d+ s$/);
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
  await expect(row.getByTestId("history-reason")).toHaveText(/^Answered: Keep \u00B7 \d+ s$/);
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
  // No search's line stands: where the place says anything, it is that the history itself lists nothing (since 2026-12-04), never that a search found none.
  await expect(page.getByTestId("history-nothing").filter({ hasText: NOTHING_FOUND })).toHaveCount(0);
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

// John's rule that nothing he cannot use is drawn (J123; J141, of two buttons that "are not doing anything"), for the
// menu of an item that a row of Read opens. In the Inbox the notice's menu holds Mark read, which the test presses.
// Once the notice has left the Inbox hera takes no mark of it, and until 2026-12-04 its menu still drew Mark read,
// not to be pressed, over a line that said why. It holds what can be pressed there and nothing else: Copy id, and
// the chat of the session that raised the notice.
test("theMenuOfAnItemOpenedFromReadHoldsOnlyWhatCanBePressed", async ({ fresh }, info) => {
  test.setTimeout(HISTORY_TEST_MS);
  const reason = reasonOf(info);
  raiseNotice(reason);
  try {
    const { page, seen } = await ownDevice(fresh, NO_HOLD);
    const more = page.getByTestId("item-menu"), entries = page.locator('.item > .bar > .menu [role="menuitem"]');
    // What the open menu holds: each entry by its test id, and whether it can be pressed.
    const held = (): Promise<[string | null, boolean][]> => entries.evaluateAll((all) => all.map((one) => [one.getAttribute("data-testid"), !one.matches(":disabled")]));
    // In the Inbox: Mark read among them, every entry to be pressed.
    const notice = await open(page, noticeRow(page, reason), "notice");
    await more.click();
    // An entry that starts a write waits out the screen's settle time, as every such control does, and can then be pressed.
    await expect.poll(held, "the menu of a notice in the Inbox").toEqual([["menu-read", true], ["menu-flag", true], ["menu-copy", true], ["menu-chat", true]]);
    await page.getByTestId("menu-read").click();
    await expect.poll(() => seen.responses("POST", "/v1/items/" + notice + "/read").map((answer) => answer.status), { message: "hera took the mark", timeout: WRITE_WAIT_MS })
      .toEqual([202]);

    // From its row of Read: the same item, out of the Inbox.
    await openHistory(page);
    const row = listed(page, notice), item = page.getByTestId("item");
    await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
    await row.getByTestId("row-open").click();
    await expect(item).toHaveAttribute("data-item", notice);
    await expect(item).toHaveAttribute("data-bar", "resolved", { timeout: LIVE_WAIT_MS });
    await expect(more).toBeEnabled();
    await more.click();
    await expect(entries.first()).toBeVisible();
    await expect.poll(held, "the menu of an item that has left the Inbox").toEqual([["menu-copy", true], ["menu-chat", true]]);
    await expect(page.locator('.item > .bar > .menu [data-testid="menu-reason"], .item > .bar > .menu .option-reason'), "a line of why").toHaveCount(0);
    // And what it holds does what it says: Copy id is pressed, and the menu shuts.
    await page.getByTestId("menu-copy").click();
    await expect(entries).toHaveCount(0);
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

// A double press on `Undo D-n` (W7's Task 40; what W5's fix wave parked for a browser: the settle time of the
// question before a decision's undo, UndoAsked of src/core/history/screen.ts over the one record of
// src/core/app/asked.ts, proved in Vitest alone until now). The question opens in John's press, and its act, which
// undoes, comes to stand under a hand that pressed a moment before. Under the page's stopped clock the row's Undo
// is pressed, and 150 ms of that clock later, inside the question's wait, the question's act is pressed where it
// stands: nothing is sent, the question stands, and its act is drawn waiting; so too a millisecond short of the
// wait's end. Once the wait has had its time one press there sends the undo, once, confirmed and under the device's
// hold, and hera, whose steward made no such decision, refuses it. A finger's tap in the phone projects and a
// mouse's click in the desktop ones.
test("aDoublePressOnUndoOfADecisionSendsOne", async ({ fresh, guard }, info) => {
  test.setTimeout(HISTORY_TEST_MS);
  const touch = info.project.name.endsWith("-phone");
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  const { page, seen } = await ownDevice(fresh, HOLD_S);
  const decided = await decidedSample();
  await alter(page, HISTORY_READS, (answer) => {
    const heras = objectOf(answer), items: unknown = heras["items"];
    return { ...heras, items: [decided, ...(Array.isArray(items) ? items : [])] };
  });
  const undone = (): string[] => seen.paths("POST").filter((path) => path.startsWith("/v1/decisions/"));
  await openHistory(page);
  await historyRead(seen);
  const row = listed(page, DECIDED), undo = action(row, "undo");
  const asked = page.getByTestId("history-confirm-question"), confirm = page.getByTestId("history-confirm-undo");
  await expect(row).toBeVisible({ timeout: ACT_WAIT_MS });
  // The row's own Undo, in view, takes a press once the row has stood in its place for the list's settle time; a
  // mouse has come over the row by then.
  await undo.scrollIntoViewIfNeeded();
  if (!touch) await row.hover();
  await expect(undo).toBeEnabled();

  // The page's clock stands from here on: the question's wait begins with the press that opens it, and none of it passes unasked.
  await stopClock(page);
  await pressAt(page, undo, touch);
  await letPass(page, DOUBLE_PRESS_MS);
  await expect(asked).toHaveText("Confirm: undo decision " + DECISION + ".");
  await expect(confirm).toHaveText("Undo " + DECISION);
  await drawnWaiting(confirm, "the question's act, 150 ms after the press that opened it");
  // The second press, on the question's act: nothing is sent, and the question stands.
  await pressAt(page, confirm, touch);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(undone(), "the second press of a double press, on the question's act").toEqual([]);
  await expect(asked).toHaveText("Confirm: undo decision " + DECISION + ".");
  // And a millisecond short of the wait's end.
  await letPass(page, SETTLE_MS - DOUBLE_PRESS_MS - 1);
  await drawnWaiting(confirm, "the question's act, a millisecond short of its wait's end");
  await pressAt(page, confirm, touch);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(undone(), "a press a millisecond short of the wait's end").toEqual([]);
  await expect(asked).toHaveText("Confirm: undo decision " + DECISION + ".");

  // Once the wait has had its time, one press there sends the one undo, which hera refuses, and the strip reads her line.
  await letPass(page, 1 + FRAMES_MS);
  await expect(confirm).toBeEnabled();
  await page.clock.resume();
  await pressAt(page, confirm, touch);
  await expect.poll(() => seen.responses("POST", UNDO_PATH), { timeout: WRITE_WAIT_MS })
    .toEqual([{ status: 404, json: expect.objectContaining({ error: expect.objectContaining({ code: "unknown_decision", reason: NO_SUCH_DECISION }) }) }]);
  expect(seen.bodies("POST", UNDO_PATH)).toEqual([{ confirmed: true, hold_ms: HOLD_S * 1_000, write_id: expect.stringMatching(WRITE_ID) }]);
  await expect(page.getByTestId("strip-line")).toHaveText(NO_SUCH_DECISION);
  await expect(asked).toHaveCount(0);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(undone(), "the one undo, and none after it").toEqual([UNDO_PATH]);
  // hera's 404 is the test's own doing.
  await expect.poll(() => guard.console, "the browser's line for hera's 404").toContain(NOT_FOUND_LINE);
  expect(takeLines(guard, NOT_FOUND_LINE)).toBe(1);
});

// The History's row of a chat that was put down (W7's Task 40; what W3 left to a browser, and W7's Task 27 holds in
// core by `aChatsRowsReadHerasReasonAsSent` of test/core/history/days.test.ts). dev-prose asks a question of its
// own with no prompt before it, and a pass pages it: the question is its chat's newest message, and the chat stands
// in the stream, whatever a test before left of it. The chat is opened from its row and put down by Done for now,
// under no hold: its row leaves the stream, and the History lists it under Today as a chat, with the reason that
// hera's page served for it, letter for letter, which is hera's words for a chat put down and the time of it; the
// row offers no action, a chat put down being neither answered nor marked read. Whatever became of the test, the
// session then asks a second question, which brings its chat back into the stream (S7.3), where every later spec
// finds it.
test("aChatsRowReadsDoneForNowWithItsTime", async ({ fresh }, info) => {
  test.setTimeout(HISTORY_TEST_MS);
  const asks = askOf("chat's first word", info.project.name), asksAgain = askOf("chat's second word", info.project.name);
  const { page, seen } = await ownDevice(fresh, NO_HOLD);
  const row = chatRow(page, PROSE), saying = (text: string): Locator => page.locator('[data-testid="message"][data-from="agent"]').filter({ hasText: text });
  later(PROSE, asks, { unposted: true });
  scan();
  try {
    // The chat, with the session's question its newest message: nothing of the session's is on its way to the chat when it is put down.
    await openChat(page, PROSE);
    const chat = (await page.getByTestId("chat").getAttribute("data-item")) ?? "";
    await expect(saying(asks), "the session's question, a message of its chat").toBeVisible({ timeout: ROW_WAIT_MS });
    await page.getByTestId("done-for-now").click();
    await expect.poll(() => seen.responses("POST", "/done").map((answer) => answer.status), { message: "hera took Done for now", timeout: WRITE_WAIT_MS }).toEqual([202]);
    await expect(row, "the chat's row has left the stream").toHaveCount(0, { timeout: WRITE_WAIT_MS });

    // Its row of the History, under Today: a chat's, with hera's reason as served, and no action.
    await openHistory(page);
    const left = today(page).locator(listed(page, chat));
    expect(await reasonAsServed(left, seen, chat)).toMatch(DONE_FOR_NOW);
    expect(member(member(served(seen, chat), "reason"), "code"), "the served reason's code").toBe(DONE_CODE);
    await expect(left.getByTestId("history-kind")).toHaveText(CHAT_KIND);
    await expect(left.getByTestId("history-row-title")).toHaveText(PROSE);
    await expect(left.getByTestId("history-action")).toHaveCount(0);
  } finally {
    later(PROSE, asksAgain, { unposted: true });
    scan();
  }
  // The session's second question brought its chat back into the stream.
  await toTheStream(page);
  await expect(row, "the chat's row is back in the stream").toBeVisible({ timeout: ROW_WAIT_MS });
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
    // awaits the freshness line's Offline). The History asks hera for its first page as it is shown, whatever the
    // engine hears (since 2026-12-14; until then it asked for nothing while the engine was not live), gets no
    // answer, has no row to show, and says so:
    // the page's clock is stopped as soon as the freshness line reads Offline, so that no minute begins while the
    // line is looked for, at whose first tick the History would compose its lines anew whatever came before.
    const answered = seen.responses("GET", "/v1/history").length;
    await goOffline(page);
    try {
      await stopClock(page);
      await expect(page.getByTestId("history")).toBeVisible();
      await expect(line).toHaveText(NOTHING_TO_SHOW, { timeout: ACT_WAIT_MS });
      await expect(page.getByTestId("history-row")).toHaveCount(0);
      expect(pagesAsked(seen), "the pages of the history asked for: one more at the least, at the showing").toBeGreaterThan(pages);
      expect(seen.responses("GET", "/v1/history").length, "the pages of the history that hera answered, as before the page was hidden").toBe(answered);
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

// John's word of 2026-12-14: "I opened the Agent Inbox app on my phone as a home screen app, so it hadn't been
// initialized before. When I went to the Read tab, it seemed to read every single item in the entire history from the
// beginning, one by one, and it took about 30 seconds before it finally showed me today's entries. It should always
// show me today first and then go into the past in that order, so I see the most recent entry immediately, no matter
// whether I've run the app before or not. It should also age items out of this list once they're more than three
// days past."
//
// A device that never ran walked hera's whole log from cursor 0 before it was live, and meanwhile its History asked
// for no page and filled from what that walk said had left the stream, the oldest first. Here a profile is paired,
// and what its device asks of hera is read from its first request on: her open items, and then a sync from the head
// they came with, never one from 0 (src/core/net/sync.ts). Its History, shown for the first time, names the three
// days to hera in each page it asks for, and draws her entries in the order she serves them, the newest first. And
// with the History in front the page is put away and shown again while hera leaves its sync unanswered: the rows are
// back at once, the engine still on its way.
test("aDeviceThatNeverRanReadsNoLogAndShowsTheNewestOfThreeDaysFirst", async ({ fresh }, info) => {
  test.setTimeout(HISTORY_TEST_MS);
  const reason = reasonOf(info);
  raiseNotice(reason);
  try {
    // Every read the profile makes of hera, from before its pairing: its address, query and all, in the order sent.
    const asked: URL[] = [];
    fresh.on("request", (request) => {
      if (request.method() === "GET" && URL.canParse(request.url())) asked.push(new URL(request.url()));
    });
    const { page, seen } = await ownDevice(fresh, NO_HOLD);

    // No walk of the log. The pairing's own polls ask one event from 0 (`limit=1`), as the pending device; every
    // other sync is the engine's. The first of them follows a read of the open items and is asked from the head
    // that read came with, which is no beginning of a log; and none is asked from before it.
    const syncs = asked.filter((url) => url.pathname === "/v1/sync" && url.searchParams.get("limit") !== "1");
    const heads = seen.responses("GET", "/v1/items").map((answer) => member(answer.json, "head")).filter((head): head is number => typeof head === "number");
    const afters = syncs.map((url) => Number(url.searchParams.get("after")));
    expect(asked.filter(ofOpenItems).length, "the device's reads of the open items").toBeGreaterThan(0);
    expect(heads.length, "hera's answers to them, each with its head").toBeGreaterThan(0);
    expect(heads[0], "the head of hera's log, which holds what the fleet has done so far").toBeGreaterThan(0);
    expect(afters.length, "the engine's syncs").toBeGreaterThan(0);
    expect(asked.findIndex(ofOpenItems), "the open items are read before any sync of the engine's").toBeLessThan(asked.indexOf(syncs[0] ?? new URL("http://none")));
    expect(afters[0], "the first sync is asked from the open items' head").toBe(heads[0]);
    expect(afters.filter((after) => after < (heads[0] ?? 0)), "the syncs asked from before that head: none, and none from 0").toEqual([]);

    // Something leaves the stream now: hera's newest entry of the history, or nearly, as the fleet goes on.
    const notice = await readNotice(page, seen, reason);

    // An entry of four days ago is joined to the end of each page of the history on its way to the page: the fixture's
    // hera is hours old and holds none, and would give the three days nothing to leave out. hera holds no such item,
    // and nothing opens it.
    const sample = objectOf(JSON.parse(fixture(JOINED_SAMPLE)));
    const number = OLD_ENTRY.toString(16);
    const old = { ...sample, id: "page:" + number.padStart(32, "0"), tag: number.padStart(16, "0"), native: { ...objectOf(sample["native"]), dedupe_key: number.padStart(64, "0") },
      reason: { ...objectOf(sample["reason"]), at: new Date(Date.now() - OLD_ENTRY_AGE_MS).toISOString() } };
    const stale = { ...old, display_digest: await digestOf({ item: old }) };
    await alter(page, HISTORY_READS, (answer) => {
      const heras = objectOf(answer), items: unknown = heras["items"];
      return { ...heras, items: [...(Array.isArray(items) ? items as unknown[] : []), stale] };
    });

    // The History, shown for the first time on this device.
    const reads = historyAsks(page), before = seen.responses("GET", "/v1/history").length;
    await openHistory(page);
    const row = today(page).locator(listed(page, notice));
    await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
    await historyRead(seen);
    // Each page it asked for names the three days: `since`, 72 hours before now.
    expect(reads.all().length, "the pages the History asked for").toBeGreaterThan(0);
    for (const one of reads.all()) {
      const since = new URL(one, "http://hera").searchParams.get("since");
      expect(Math.abs(Date.now() - REACH_MS - Date.parse(since ?? "")), "the bound that " + one + " names, against 72 hours before now").toBeLessThan(CLOCKS_APART_MS);
    }
    // Newest first: hera serves her newest entry first (C3.2), and the rows drawn of what she served stand in her
    // order, her first among them; a row that she did not serve left the stream since, and stands where its time puts it.
    const servedIds = [...new Set(seen.responses("GET", "/v1/history").slice(before).flatMap((answer) => {
      const items: unknown = member(answer.json, "items");
      return (Array.isArray(items) ? items : []).map((one: unknown) => String(member(one, "id")));
    }))];
    const rows = await drawn(page);
    expect(servedIds.length, "the entries hera served").toBeGreaterThan(0);
    expect(rows, "hera's newest entry is drawn").toContain(servedIds[0]);
    expect(rows.filter((id) => servedIds.includes(id)), "the rows of what hera served, in the order she served them").toEqual(servedIds.filter((id) => rows.includes(id)));
    // The entry of four days ago came with her page, and is no row: the list holds nothing from before the three days.
    expect(servedIds, "the entries the page was served, the joined one among them").toContain(stale.id);
    expect(rows, "the rows drawn").not.toContain(stale.id);
    await expect(listed(page, stale.id)).toHaveCount(0);
    // And every entry of her own left the stream within the three days. On a hera as young as the fixture's that holds of
    // itself: that she leaves out what is older for the `since` asked is her own tests' to hold
    // (gateway/tests/test_reads.py), and that the page names it and keeps nothing older, the unit cases'
    // (test/core/history/model.test.ts, "three days, newest first").
    for (const answer of seen.responses("GET", "/v1/history").slice(before)) {
      const items: unknown = member(answer.json, "items");
      for (const one of Array.isArray(items) ? items as unknown[] : []) {
        if (member(one, "id") === stale.id) continue;
        const at = Date.parse(String(member(member(one, "reason"), "at")));
        expect(Date.now() - at, "how long ago " + String(member(one, "id")) + " left the stream").toBeLessThan(REACH_MS + CLOCKS_APART_MS);
      }
    }

    // Whatever the sync is doing. The page is put away, which empties the History (the design, 7.3), and shown
    // again while hera leaves its sync unanswered: the History asks for its first page at the showing, and the
    // notice's row is back while the engine is still on its way to hera.
    let give: () => void = () => undefined;
    const given = new Promise<void>((go) => {
      give = go;
    });
    const kept = async (route: Route): Promise<void> => {
      await given;
      await route.continue();
    };
    const freshness = page.getByTestId("freshness");
    await setVisibility(page, "hidden");
    await expect(freshness).toHaveAttribute("data-state", "hidden");
    await expect(page.getByTestId("history-row")).toHaveCount(0);
    await historyPaced(page);
    const pages = pagesAsked(seen);
    await page.route(SYNCS, kept);
    try {
      await setVisibility(page, "visible");
      await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
      expect(await freshness.getAttribute("data-state"), "the engine, whose sync hera has not answered").toBe("syncing");
      expect(pagesAsked(seen), "the pages of the history asked for at the showing").toBeGreaterThan(pages);
      // The sync is let through: the engine goes live, the connection's line leaves the rows, and they stand.
      give();
      await expect(freshness).toHaveAttribute("data-state", "live", { timeout: LIVE_WAIT_MS });
      await expect(row).toBeVisible();
      await expect(page.getByTestId("history-line")).toHaveCount(0);
    } finally {
      give();
      await page.unroute(SYNCS, kept);
    }
  } finally {
    noNotice();
  }
});

// John's decision J53, "Keep the search" (W7's Task 48). The words are the page's memory alone the whole time: in
// each of the three cases nothing the page keeps, and no entry of the browser's history, holds them.

test("backFromAResultReturnsToTheSameWordsResultsRowAndPlace", async ({ fresh }, info) => {
  test.setTimeout(HISTORY_TEST_MS);
  const reason = reasonOf(info);
  raiseNotice(reason);
  try {
    const { page, seen } = await ownDevice(fresh, NO_HOLD);
    const named = requestsNaming(page, KEPT_WORD);
    const notice = await readNotice(page, seen, reason);
    // The search, a list of two panes and more, and the notice's row low in it, in view.
    const { row, rows, offset } = await searchedLow(page, seen, notice);
    const field = page.getByTestId("history-search"), item = page.getByTestId("item"), selected = page.locator('[data-testid="history-row"][data-selected="true"]');
    expect(named(), "the one search").toEqual([KEPT_ASKED]);

    // The row's own control: its item's screen, and the History's is gone. The words are in no entry and no store meanwhile.
    await row.getByTestId("row-open").click();
    await expect(item).toHaveAttribute("data-item", notice);
    await expect(page.getByTestId("history")).toHaveCount(0);
    expect(new URL(page.url()).pathname).toMatch(/^\/item\/[0-9a-f]{16}$/);
    expect(await keptOutsideTheScreen(page), "everything the page keeps, under the item's screen").not.toMatch(KEPT_WORD);

    // The browser's Back: the same words, the same rows in the same order, the row that was opened selected, and the scroller where it stood.
    await page.goBack();
    await expect(page.getByTestId("history")).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/history");
    await expect(field).toHaveValue(KEPT_WORDS);
    await expect(row).toBeVisible();
    expect(await drawn(page), "the rows of the search, as before the item was opened").toEqual(rows);
    await expect(row).toHaveAttribute("data-selected", "true");
    await expect(row.getByTestId("row-open")).toHaveAttribute("aria-current", "true");
    await expect(selected).toHaveCount(1);
    await expect.poll(async () => Math.abs((await scrolledTo(page)) - offset), { message: "the scroller stands where it stood, at " + String(offset), timeout: ACT_WAIT_MS })
      .toBeLessThanOrEqual(SAME_PLACE_PX);
    await expect(row).toBeInViewport();

    // Nothing was asked of hera for the search at the return, nor is anything once its pause would have had its time.
    await waitedOut(page, SEARCH_DEBOUNCE_MS);
    await page.waitForTimeout(NOTHING_SENT_MS);
    expect(named(), "the one search, and none at the return").toEqual([KEPT_ASKED]);
    expect(await drawn(page)).toEqual(rows);
    expect(Math.abs((await scrolledTo(page)) - offset), "the scroller, still where it stood").toBeLessThanOrEqual(SAME_PLACE_PX);
    expect(await keptOutsideTheScreen(page), "everything the page keeps, at the return").not.toMatch(KEPT_WORD);
  } finally {
    noNotice();
  }
});

// The other screen that the History pushes over itself: the chat that a row's own Chat opens (what W7's Task 48
// left to Task 40; `openHistoryChat` of src/core/history/screen.ts, which pushes only once hera has answered). A
// poll of dev-prose's that this device answered offers Chat on its row of the History. The search, the poll's row
// low in it, in view and selected as a key selects it; its Chat, which has hera open the session's chat and types
// nothing: the chat's screen stands, and the History's is gone. The browser's Back: the same words, the same rows
// in the same order, the row selected, and the scroller where it stood, with nothing asked of hera for the search.
test("backFromAChatThatARowOpenedReturnsToTheSameWordsResultsRowAndPlace", async ({ fresh }, info) => {
  test.setTimeout(HISTORY_TEST_MS);
  const touch = info.project.name.endsWith("-phone");
  const poll = declaredPoll(askOf("chat", info.project.name));
  const { page, seen } = await ownDevice(fresh, NO_HOLD);
  const named = requestsNaming(page, KEPT_WORD);
  await answered(page, poll, typedIn(PROSE), RECEIPT_WAIT_MS);
  // The search, a list of two panes and more, and the poll's row low in it, in view.
  const { row, rows } = await searchedLow(page, seen, poll);
  const field = page.getByTestId("history-search"), chat = action(row, "chat"), selected = page.locator('[data-testid="history-row"][data-selected="true"]');
  expect(named(), "the one search").toEqual([KEPT_ASKED]);
  await expect(chat).toHaveText(CHAT);
  // The row is selected, as J or Tab selects it: the focus comes to its own control, with the list left where it stands.
  await row.getByTestId("row-open").evaluate((control) => { if (control instanceof HTMLElement) control.focus({ preventScroll: true }); });
  await expect(row).toHaveAttribute("data-selected", "true");
  // The row's Chat takes a press once the row has stood in its place for the list's settle time, and is drawn
  // waiting until then; a mouse has come over the row by then. It is waited for here, before the list's place is
  // read: Playwright's own press of a control that is not enabled tries again, and at each try brings the control
  // into view by `scrollIntoView`, to the end, the middle or the start of its scroller in turn, which moves the
  // list by a few pixels or by half a pane (seen in the whole run of 2026-11-27: 31, 312 and 335 px); the page
  // then keeps, and gives back, the place that the test itself moved the list to.
  if (!touch) await row.hover();
  await expect(chat).toBeEnabled();
  const offset = await scrolledTo(page);

  // The row's Chat, pressed at its middle where it stands: hera opens the session's chat, and the page pushes it
  // over the History, at its own tag's path. The control is whole in view, so the press brings nothing into view
  // (`pressAt`), and the list stands at `offset` as the History goes under the chat.
  await expect(chat, "the row's Chat is whole in view, and a press of it moves no list").toBeInViewport({ ratio: 1 });
  await pressAt(page, chat, touch);
  await expect(page.locator('[data-testid="chat"][data-listed="true"]'), "dev-prose's chat, listed").toBeVisible({ timeout: WRITE_WAIT_MS });
  await expect(page.getByTestId("history")).toHaveCount(0);
  expect(new URL(page.url()).pathname).toMatch(/^\/item\/[0-9a-f]{16}$/);
  expect(await keptOutsideTheScreen(page), "everything the page keeps, under the chat's screen").not.toMatch(KEPT_WORD);

  // The browser's Back: the same words, the same rows in the same order, the row selected, and the scroller where it stood.
  await page.goBack();
  await expect(page.getByTestId("history")).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/history");
  await expect(field).toHaveValue(KEPT_WORDS);
  await expect(row).toBeVisible();
  expect(await drawn(page), "the rows of the search, as before the chat was opened").toEqual(rows);
  await expect(row).toHaveAttribute("data-selected", "true");
  await expect(selected).toHaveCount(1);
  await expect.poll(async () => Math.abs((await scrolledTo(page)) - offset), { message: "the scroller stands where it stood, at " + String(offset), timeout: ACT_WAIT_MS })
    .toBeLessThanOrEqual(SAME_PLACE_PX);
  await expect(row).toBeInViewport();

  // Nothing was asked of hera for the search at the return, nor is anything once its pause would have had its time.
  await waitedOut(page, SEARCH_DEBOUNCE_MS);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(named(), "the one search, and none at the return").toEqual([KEPT_ASKED]);
  expect(await drawn(page)).toEqual(rows);
  expect(await keptOutsideTheScreen(page), "everything the page keeps, at the return").not.toMatch(KEPT_WORD);
});

test("aKeptSearchGoesWhenThePageWasHidden", async ({ fresh }, info) => {
  test.setTimeout(HISTORY_TEST_MS);
  const reason = reasonOf(info);
  raiseNotice(reason);
  try {
    const { page, seen } = await ownDevice(fresh, NO_HOLD);
    const named = requestsNaming(page, KEPT_WORD), asks = historyAsks(page);
    const notice = await readNotice(page, seen, reason);
    const { row, joined } = await searchedLow(page, seen, notice);
    const field = page.getByTestId("history-search"), item = page.getByTestId("item");
    await row.getByTestId("row-open").click();
    await expect(item).toHaveAttribute("data-item", notice);
    await expect(page.getByTestId("history")).toHaveCount(0);

    // The page is hidden under the item's screen, which purges what the History holds (the design, 7.3), the search
    // that was kept with it; and shown again. The History's next showing reads as many pages as its first: where
    // the two and the search are more than hera gives a device at once, the rest is waited for.
    const asked = asks.all().length, owed = 2 * (asked - 1) + 2 - PAGES_AT_ONCE;
    if (owed > 0) await page.waitForTimeout(owed * PAGE_EARNED_MS);
    await syncNow(page);
    await expect(item).toHaveAttribute("data-item", notice, { timeout: LIVE_WAIT_MS });

    // Back: the field is empty, and the list is the pages': the notice's row, read from hera anew, none of the
    // rows that were joined to the search, no row selected, and the scroller at its top.
    await page.goBack();
    await expect(page.getByTestId("history")).toBeVisible();
    await expect(field).toHaveValue("");
    await expect(row).toBeVisible({ timeout: LIVE_WAIT_MS });
    await historyRead(seen);
    expect((await drawn(page)).filter((id) => joined.includes(id)), "the rows of the search that are still drawn").toEqual([]);
    await expect(page.locator('[data-testid="history-row"][data-selected="true"]')).toHaveCount(0);
    expect(await scrolledTo(page), "the scroller, at its top").toBe(0);
    await waitedOut(page, SEARCH_DEBOUNCE_MS);
    await page.waitForTimeout(NOTHING_SENT_MS);
    expect(named(), "the one search, and none after the page was hidden").toEqual([KEPT_ASKED]);
    expect(asks.all().length, "the History read its pages again").toBeGreaterThan(asked);
    expect(await keptOutsideTheScreen(page), "everything the page keeps").not.toMatch(KEPT_WORD);
  } finally {
    noNotice();
  }
});

test("aSearchLeftByTheNavigationIsNotKept", async ({ fresh }) => {
  test.setTimeout(HISTORY_TEST_MS);
  const { page, seen } = await ownDevice(fresh, NO_HOLD);
  const named = requestsNaming(page, KEPT_WORD);
  // The search, found, with its list scrolled: the rows joined to hera's answer.
  const { joined } = await searchedLow(page, seen, null);
  const field = page.getByTestId("history-search");
  expect(named(), "the one search").toEqual([KEPT_ASKED]);

  // The navigation's Fleet, and its History again: nothing was pushed from the History, and its search went with its screen, as built.
  await page.getByTestId("nav-fleet").click();
  await expect(page.getByTestId("fleet")).toBeVisible({ timeout: ACT_WAIT_MS });
  await expect(page.getByTestId("history")).toHaveCount(0);
  await openHistory(page);
  await expect(field).toHaveValue("");
  await expect(page.getByTestId("history-progress")).toHaveCount(0);
  expect((await drawn(page)).filter((id) => joined.includes(id)), "the rows of the search that are still drawn").toEqual([]);
  await expect(page.locator('[data-testid="history-row"][data-selected="true"]')).toHaveCount(0);
  await waitedOut(page, SEARCH_DEBOUNCE_MS);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(named(), "the one search, and none after the navigation").toEqual([KEPT_ASKED]);
  expect(await keptOutsideTheScreen(page), "everything the page keeps").not.toMatch(KEPT_WORD);
});
