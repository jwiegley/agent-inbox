// Phase 2D's run in the browser (app/README.md, "Phase 2D's run"; the
// design, section 13's W5 row), against the fixture fleet, in both engines:
// each test is one row of the native run, under its number, and declares its
// own question, so that no row depends on another. A declared, protected
// poll with its deadline and its default; its answer, recorded, and what the
// History reads of it; an Undo inside the hold; the same poll answered from
// the bar pinned over the composer of its session's chat, and answered as
// text by a message of John's; the poll that leaves when its session moves
// on; a declared chat, blocking until John replies; a declaration beside a
// menu, which is one card; a menu answered in its pane, and a tap inside its
// hold that is not sent once a pass has found its question gone from the
// pane; a hold, which is a notice, and its
// end in the History; the steward's question; and a Positron poll, whose
// text is fetched each time it is shown and kept by no store, and of whose
// answer the journal keeps the id and the time alone (J43). Row 14, the
// iPad's, has no test of its own: rows 1 and 8 run in the four projects, of
// which two are the wide layout, and each says which layout it stands in.
//
// The History is read through its own screen. Each row that ends there
// holds the row's reason to the bytes that `GET /v1/history` served the
// page (`watch`), and then to the words the native run read.
//
// Where the plan's table and the native run's Result column differ, the
// Result column stands (the pre-flight ruling for this task): a Positron
// row reads `Positron item` only until its own read is in, and its session
// and its question after it; a card answered in its pane and left alone
// reads `Answered at the terminal`; and a default line ends with the time left,
// which is matched by its form and not by its minutes.
//
// The run has one fleet, which the four projects use one after another, and
// what one test sent stays sent. So a row that sends an answer or a message
// pairs a device of its own (web/README.md, "hera paces a device"), a row
// finds a declared question by the id its declaration printed, and each
// ends with the question it declared closed: answered, with the answer seen
// in the pane; or left by its session, which says more with nothing typed.
// The file's last row for dev-prose, row 7, ends with the session's reply
// to John's message, which the specs after it need of that session's chat.
//
// What the file types and leaves, in a project. Typed operations: nine, on
// nine devices, of which one is undone (row 3) and one is never typed, its
// hold dropped (row 10): an answer in rows 2, 3, 4, 8, 10, 13 and 15, and a
// message in rows 5 and 7. Into dev-prose's pane four lines are typed (rows
// 2, 4, 5 and 7), and into dev-positron's two (rows 13 and 15); dev-menu's
// menu is answered once by hera (row 8) and twice in its pane by the test
// (rows 9 and 10). Row 10 stops the run's gateway for the seconds in which
// its pane is answered and its one pass is made, and lets it go on. It leaves
// dev-menu at its prompt with no card, no hold on dev-limited, the steward's
// question open and unanswered, and no declared question standing.
//
// Two numbers are called the badge, and row 7 reads both. hera's
// `counts.badge` (C2.6) counts the open blocking and time-sensitive items,
// and the row reads it from a sync. The Inbox entry's badge in the
// navigation counts the rows the Inbox lists, of every run (J126), and the
// row holds it to the number of the rows on the page. Until 2026-12-04 the
// row looked for hera's number in the drawn badge, which holds only on a
// fleet whose every other row is blocking: with e2e/chat.spec.ts before
// this file in one run it failed, hera's 3 against a drawn 4 or 5, the
// chats that spec leaves listed in the rest being rows too.
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { firstLine } from "../src/core/stream/row";
import { parseWireTime } from "../src/core/wire/time";
import { expect, LIVE_WAIT_MS, pairIn, test } from "./fixtures";
import { openHistory, openSettings, syncNow, takeSettingsReports, toTheStream } from "./support/appPage";
import { agentIds, chatRow, openChat, ownDevice, say } from "./support/chat";
import { readEnv } from "./support/env";
import {
  answerMenuInThePane, declare, later, openForm, paneHolds, paneKeys, pauseLoop, resumeLoop, scan, STRICT_TAKEN, typedIn, typedOnce,
} from "./support/fleet";
import { restoreFleet, setFleet } from "./support/fleetPage";
import { pauseGateway, resumeGateway, uniqueName } from "./support/gateway";
import {
  ACT_WAIT_MS, backToTheStream, dump, HOLD_S, itemWrites, member, open, openByLink, openItem, openStream, option, optionsStandInert, question, RECORDED_WAIT_MS, ROW_WAIT_MS,
  rowOf, saidBy, setVisibility, watch, WRITE_WAIT_MS,
} from "./support/page";
import type { Watched } from "./support/page";

// The sessions of the fleet that the rows ask through, by their titles.
const PROSE = "dev-prose";
const MENU = "dev-menu";
const LIMITED = "dev-limited";
const STEWARD = "dev-steward";
const POSITRON = "dev-positron";
// The steward's question, which the fleet asks once, and its line under the header (S6.2).
const STEWARD_QUESTION = "stq:dev-steward:dev-1";
const STEWARD_STATUS = "Q dev-1 \u00B7 blocks 1 item";

// The declared poll of rows 1 to 6, as the native run declared it: two options, each with its consequence.
const SHIP = "Ship", HOLD = "Hold";
const SHIP_MEANS = "the fixture build goes out to the two fixture hosts";
const HOLD_MEANS = "nothing changes until the next fixture run";
// What dev-prose's pane shows once it has taken each option: the label, and nothing else.
const SHIP_TYPED = "> " + SHIP, HOLD_TYPED = "> " + HOLD;
// What the session says when it moves on from a question it declared, with no prompt of John's before it (row 6).
const MOVED_ON = "Never mind.";
// John's own message that answers the poll as text (row 5), and his reply to the declared chat (row 7).
const ROW5_TEXT = "Ship it after the tests pass.";
const ROW7_TEXT = "The fixture host takes it.";

// The fixture menu's own question, which row 8's declaration names, and its two options as the declaration names them.
const MENU_QUESTION = "Which policy should be used for this evaluation?";
const STRICT = "Strict", PERMISSIVE = "Permissive";
// What dev-menu's pane says once its menu has taken option 2.
const PERMISSIVE_TAKEN = "Using Permissive for the evaluation.";

// The reason of the hold that makes dev-limited's notice (row 11), and what hera adds to it (C8.10).
const HOLD_REASON = "usage limit reached";
const HOLD_TAIL = "; answer or recover it in the session.";

// The Positron poll of rows 13 and 15: its question, and its two options, each with its consequence.
const POSITRON_ASK = "Retry the fixture shard on lane nine?";
const RETRY = "Retry it", SKIP = "Skip it";
const RETRY_MEANS = "the shard runs again on the same lane";
const SKIP_MEANS = "the shard is left out of the fixture report";
const POSITRON_POLL: readonly string[] = ["--ask", POSITRON_ASK, "--option", "A|" + RETRY + "|" + RETRY_MEANS, "--option", "B|" + SKIP + "|" + SKIP_MEANS];
// What stands where a Positron item's text is not held: a row's title, and the page's title (the design, section 8).
const POSITRON_ITEM = "Positron item";
// What dev-positron's pane shows once it has taken option A.
const RETRY_TYPED = "> " + RETRY;

// hera's lines (C11.1, C11.2), each as hera composed it.
const RECORDED = "\u2713 Recorded";
const ANSWERED_TEXT = "Answered (text)";
const RESOLVED_IN_SESSION = "Resolved in the session";
const ANSWERED_IN_PANE = /^Answered at the terminal(?:: \S+)?$/;
// A card whose question a pass of the scanner found gone from its pane (C1.5 `question_gone`), and the strip's line
// for a held tap that hera dropped because its card left so, with no winner to name: C11.2's `resolved` row, alone.
const QUESTION_GONE = "Question gone";
const NOT_SENT = "Not sent";
const ANSWERED_B = /^Answered B \u00B7 \d+ s$/;
const HOLD_ENDED = /^Hold ended \d\d:\d\d$/;
// A clock time, as a row's deadline mark and a default line read one (C11.0).
const CLOCK = /^\d\d:\d\d$/;

// A row pairs a device of its own, waits for the fleet more than once, and ends once a pane holds its answer.
const ROW_TEST_MS = 300_000;
// How long hera has to record an answer that it held for HOLD_S first.
const RECEIPT_WAIT_MS = HOLD_S * 1_000 + RECORDED_WAIT_MS;
// How long the session has to reply to what was typed into it.
const REPLY_WAIT_MS = 60_000;
// How long after an Undo a pane is read again: longer than the hold.
const AFTER_HOLD_MS = 8_000;
// How long row 9's card stands before its menu is answered in the pane. hera lists its own sessions every 10 s and
// judges its cards every 5 s (LOCAL_PERIOD_S of gateway/agent_inbox/readers/catalog.py, TICK_S of engine.py), and
// it reads a card's session at once only at the first listing that shows the session out of its menu after one
// that showed it there (C1.8's rule 7, `_transcript_watch` of withdrawal.py); a menu answered before any listing
// showed it is read at the rule's own pace, once a minute.
const LISTED_WAIT_MS = 15_000;
// Row 10's hold: the device's 5 s doubled, as Settings doubles it, 10 s, the most hera takes (`holdMs` of
// src/core/item/hold.ts). hera learns of a pass at its next tick, and a tick begins every 5 s (TICK_S of
// gateway/agent_inbox/engine.py): a tick that has the row's pass before it begins inside a hold of 10 s wherever the
// tap falls against hera's clock, and inside one of 5 s only where the tap happens to fall well.
const DOUBLED_HOLD_MS = 2 * HOLD_S * 1_000;
// How long after that hold has run out the pane is read again.
const AFTER_DOUBLED_HOLD_MS = DOUBLED_HOLD_MS + 3_000;
// How long before row 10's tap the fleet's loop is stopped, which gives a pass that it had just begun time to end
// before the pane is answered: a pass took some 3.5 s in the runs that were timed.
const LOOP_STILL_MS = 5_000;
// How long a row or a screen has to read its text once the read that brings it is let go.
const TEXT_WAIT_MS = 10_000;
// How long hera has to say a question just declared a second time: its item comes at one revision and goes to the
// next within seconds, and a Positron row whose text was read at the first is drawn withheld again at the second
// (web/README.md, "The waits a spec respects"; the time that e2e/positron.spec.ts gives it).
const SECOND_WORD_MS = 12_000;

// The words a row's declaration asks, each project's and each row's its own.
function askOf(row: number, project: string): string {
  return "Ship the fixture build of row " + String(row) + " for " + project + "?";
}

// The poll of rows 1 to 6 declared for dev-prose under `ask`, and paged: its item's id. A, Ship, is recommended;
// it is blocking and protected; its deadline is two hours on; and its default is B, Hold.
function declaredPoll(ask: string): string {
  const id = "ask:" + declare(PROSE, [
    "--ask", ask, "--option", "A|" + SHIP + "|" + SHIP_MEANS, "--option", "B|" + HOLD + "|" + HOLD_MEANS, "--recommended", "A", "--blocking", "--deadline", "2h",
    "--default", "B", "--protected",
  ]);
  scan();
  return id;
}

// The question pinned over a chat's composer for the item `id`, and its option of the key `key`.
function pinnedOf(page: Page, id: string): Locator {
  return page.locator('[data-testid="pinned"][data-item="' + id + '"]');
}
function pinnedOption(page: Page, id: string, key: string): Locator {
  return pinnedOf(page, id).getByTestId("option").and(page.locator('[data-key="' + key + '"]'));
}

// The default line of a question whose default is the option `label`, by the clock time `by`, with the time left
// in the form `left` (S6.1): the time left is matched by its form, since its minutes are the run's own.
function defaultLine(by: string, label: string, left: string): RegExp {
  return new RegExp("^Default by " + by + ": " + label + " \\u00B7 in " + left + "$");
}

// The row's deadline mark: the clock before its time, in the attention's colour.
function deadlineMark(row: Locator): Locator {
  return row.locator('[data-testid="row-mark"][data-tone="attention"]');
}

// The Options block of what scrolls. Since 2026-11-30 an item whose panel holds its options' buttons lists them
// nowhere else: each button says its option, with the first line of its consequence, and the block is not drawn
// (the owner's word: an item the inbox can answer showed each option twice).
function optionsBlock(page: Page): Locator {
  return page.getByTestId("item-options");
}

// The answers that the context's pages sent so far, each as its option and its path.
function answers(seen: Watched): unknown[] {
  return seen.bodies("POST", "/answer").map((body) => [member(body, "choice"), member(body, "path")]);
}

// The id that hera's answer to the context's first write to a path that ends with `pathEnds` gives its hold, once that answer has come.
async function holdOf(seen: Watched, pathEnds: string): Promise<string> {
  await expect.poll(() => seen.responses("POST", pathEnds).map((answer) => answer.status), { message: "hera took the write, and holds it", timeout: WRITE_WAIT_MS }).toEqual([202]);
  return String(member(seen.responses("POST", pathEnds)[0]?.json, "hold_id"));
}

// The session's chat, opened by Chat on the bar of the poll `id`, whose screen is in front: awaited until the chat
// is listed and shows that poll pinned over its composer.
async function chatFromThePoll(page: Page, id: string): Promise<Locator> {
  await page.getByTestId("escape-chat").click();
  await expect(page.locator('[data-testid="chat"][data-listed="true"]'), "the session's chat, listed").toBeVisible({ timeout: WRITE_WAIT_MS });
  const pinned = pinnedOf(page, id);
  await expect(pinned, "the poll, pinned over the composer").toBeVisible({ timeout: ROW_WAIT_MS });
  return pinned;
}

// The reason under which hera's pages of the history, as the context was served them, hold the item `id`: its
// `reason.text` in the newest page that holds it, and null while none does.
function servedReason(seen: Watched, id: string): string | null {
  for (const answer of seen.responses("GET", "/v1/history").reverse()) {
    const items: unknown = member(answer.json, "items");
    const found: unknown = (Array.isArray(items) ? items : []).find((one: unknown) => member(one, "id") === id);
    const text = member(member(found, "reason"), "text");
    if (typeof text === "string") return text;
  }
  return null;
}

// The History, opened by its entry of the navigation, and the row of the item `id` in it: the row's reason is the
// text that hera's page of the history served for that item, byte for byte, and is given back. Where `said` is the
// label of the option that an answer of John's own took, the row says her `Answered <key> \u00B7 <secs> s` with that
// label in the key's place and her time after it (the lead's word of 2026-12-04; `answerSaid` of src/core/history/days.ts).
async function historyReason(page: Page, seen: Watched, id: string, said: string | null = null): Promise<string> {
  await openHistory(page);
  const row = page.locator('[data-testid="history-row"][data-item="' + id + '"]');
  await expect(row, "the item's row of the History").toBeVisible({ timeout: ROW_WAIT_MS });
  await expect.poll(() => servedReason(seen, id), { message: "a page of the history that hera served holds the item", timeout: ACT_WAIT_MS }).not.toBeNull();
  const served = servedReason(seen, id) ?? "";
  expect(await row.getByTestId("history-reason").textContent(), "the row's reason is the served one" + (said === null ? "" : ", with the label of what he answered"))
    .toBe(said === null ? served : served.replace(/^Answered \S+ \u00B7 (?=\d+ s$)/, () => "Answered: " + said + " \u00B7 "));
  return served;
}

// The Inbox's badge as the page draws it, and the rows the Inbox lists: the badge's number, 0 where none is drawn,
// and the number of rows that are items. The badge counts those rows, of every run (J126, 2026-12-03:
// `StreamView.listed` of src/core/stream/model.ts); it is not hera's `counts.badge`, which counts the open blocking
// and time-sensitive items alone (C2.6) and is read from a sync (`syncedBadge`).
async function drawnAndListed(page: Page): Promise<[number, number]> {
  const drawn = await page.getByTestId("nav-badge-stream").allTextContents();
  return [drawn[0] === undefined ? 0 : Number.parseInt(drawn[0], 10), await page.locator('[data-testid="row"][data-item]').count()];
}

// hera has read a pass that the scanner made from now on: a pass is made here, and a sync's health is asked until
// its scanner's last pass is no older than that. A row that compares two readings of hera's counts begins after it:
// run first on a new gateway, alone, it would else take its first reading while the fleet's first passes are still
// being read, and take the questions they bring for a change of its own making (seen 2026-12-04 on webkit-phone,
// one run in two of row 7 alone: hera's badge read 1, and after the row's declaration 3).
async function fleetIsRead(page: Page, seen: Watched): Promise<void> {
  const from = Date.now();
  scan();
  await expect.poll(async () => {
    await syncNow(page);
    const at = member(member(member(seen.responses("GET", "/v1/sync").at(-1)?.json, "health"), "scanner"), "last_pass_at");
    return typeof at === "string" && (parseWireTime(at) ?? 0) >= from;
  }, { message: "hera has read a pass made since the row began", timeout: ROW_WAIT_MS }).toBe(true);
}

// The counts' `badge` (C2.6) of a sync that the page makes now, read from hera's answer to it.
async function syncedBadge(page: Page, seen: Watched): Promise<number> {
  const before = seen.responses("GET", "/v1/sync").length;
  await syncNow(page);
  await expect.poll(() => seen.responses("GET", "/v1/sync").length, { message: "hera answered the sync", timeout: LIVE_WAIT_MS }).toBeGreaterThan(before);
  const badge = member(member(seen.responses("GET", "/v1/sync").at(-1)?.json, "counts"), "badge");
  if (typeof badge !== "number") throw new Error("the sync's answer names no badge among its counts");
  return badge;
}

// dev-menu's menu opened anew on the page: the card of the menu before it is answered in its pane, where it still
// stands, and awaited until its row has left the page, since a card that left its pane is gone at hera's next tick
// and not at once; then `before` is run, and a fresh menu is asked for and paged.
async function freshMenu(page: Page, before: () => void = () => undefined): Promise<void> {
  await answerMenuInThePane();
  await expect(question(page, MENU), "the card of the menu before has left").toHaveCount(0, { timeout: ROW_WAIT_MS });
  before();
  openForm(MENU);
}

// A device of the test's own, paired with no one at the terminal, under the hold that a new device has, and what
// its pages ask and are answered: its page is left where the pairing left it, and loaded by the test.
async function pairedDevice(fresh: BrowserContext): Promise<{ page: Page; seen: Watched }> {
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("p2d"));
  return { page, seen };
}

interface Held {
  // How many requests have been held back or passed on so far.
  asked(): number;
  // Every request held goes on to hera, and every later one goes at once.
  letGo(): void;
}

// From now on each request of the page that `named` picks waits, unanswered, until `letGo` is called, and then
// goes on to hera as it stands: what the page shows meanwhile is what it shows before the text has come.
async function holdBack(page: Page, named: (url: URL) => boolean): Promise<Held> {
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => { release = resolve; });
  let asked = 0;
  await page.route(named, async (route) => {
    asked += 1;
    await released;
    await route.continue();
  });
  return { asked: () => asked, letGo: () => { release(); } };
}

// The rows' read of their text that names the item `id`.
function rowReadsOf(id: string): (url: URL) => boolean {
  return (url) => url.pathname === "/v1/items" && (url.searchParams.get("ids") ?? "").split(",").includes(id);
}

// How many times the context's pages have asked hera for the item `id` whole.
function wholeReads(seen: Watched, id: string): number {
  return seen.paths("GET").filter((path) => path === "/v1/items/" + id).length;
}

// The Positron poll declared for dev-positron and paged: its item's id, and when it was declared.
function positronPoll(): { id: string; at: number } {
  const id = "ask:" + declare(POSITRON, [...POSITRON_POLL]);
  scan();
  return { id, at: Date.now() };
}

// The Positron poll's item, on screen with its text, hidden and shown again: hidden, the page is covered and the
// screen holds the question no more; shown, the item is asked for whole again, and the question is back.
async function hiddenAndShownAgain(page: Page, seen: Watched, id: string): Promise<void> {
  const cover = page.getByTestId("cover"), asked = page.getByTestId("panel-question");
  const before = wholeReads(seen, id);
  expect(before, "the item was read whole to be shown").toBeGreaterThan(0);
  await setVisibility(page, "hidden");
  await expect(cover).toBeVisible();
  await expect(asked).toHaveCount(0);
  await setVisibility(page, "visible");
  await expect(cover).toBeHidden();
  await expect.poll(() => wholeReads(seen, id), { message: "GET /v1/items/{id} is made again", timeout: LIVE_WAIT_MS }).toBeGreaterThan(before);
  await expect(page.getByTestId("item")).toHaveAttribute("data-bar", "options", { timeout: TEXT_WAIT_MS });
  await expect(asked).toHaveText(POSITRON_ASK);
}

// The store of the answer journal in what a page keeps, and the kind an answer's row is signed as there
// (src/core/security/journal.ts).
const JOURNAL = "journal";
const SIGNED_AS_AN_ANSWER = "answer";

// The rows of the journal in `kept`, a parsed dump: each with its key.
function journalOf(kept: unknown): unknown[] {
  const rows: unknown = member(member(kept, "stores"), JOURNAL);
  if (!Array.isArray(rows)) throw new Error("the dump names no store " + JOURNAL);
  const all: unknown[] = rows;
  return all;
}

// Every object that `value` holds, at any depth, whose `id` is `id`.
function namedBy(value: unknown, id: string): unknown[] {
  if (typeof value !== "object" || value === null) return [];
  const below = Object.values(value).flatMap((one: unknown) => namedBy(one, id));
  return member(value, "id") === id ? [value, ...below] : below;
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("row1ADeclaredProtectedPollWithADeadlineAndADefault", async ({ page }, info) => {
  test.setTimeout(ROW_TEST_MS);
  const phone = info.project.name.endsWith("-phone"), ask = askOf(1, info.project.name);
  const id = declaredPoll(ask);
  await openStream(page);
  // Row 14: the same lines in one column and in three.
  await expect(page.getByTestId("app")).toHaveAttribute("data-layout", phone ? "one" : "three");

  // The row `POLL ! . dev-prose . hera` in the blocking run, with its deadline's mark.
  const row = rowOf(page, id), mark = deadlineMark(row);
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(row).toHaveAttribute("data-run", "blocking");
  await expect(row.getByTestId("row-kind")).toHaveText("POLL");
  await expect(row.getByTestId("row-bang")).toHaveText("!");
  await expect(row.getByTestId("row-title")).toHaveText(PROSE);
  await expect(row.getByTestId("row-host")).toHaveText("\u00B7 hera");
  await expect(mark).toHaveText(CLOCK);
  const by = (await mark.textContent()) ?? "";

  // On its screen: the header, the status line, the response as Markdown, and the default line, which names the
  // time of the row's mark and B's label, and then says how long is left.
  await open(page, row);
  if (!phone) await expect(row, "the row stands in the list beside its item").toBeVisible();
  await expect(page.getByTestId("item-header")).toHaveText(/^POLL ! \u00B7 dev-prose \u00B7 hera \u00B7 /);
  await expect(page.getByTestId("item-status")).toHaveText(/^Waiting at a prompt for \d+ min \u00B7 Claude \u00B7 dev-fleet$/);
  await expect(page.getByTestId("item-context")).toHaveAttribute("data-format", "markdown");
  await expect(page.getByTestId("item-context")).toContainText(ask);
  await expect(page.getByTestId("panel-question")).toHaveText(ask);
  await expect(page.getByTestId("panel-default")).toHaveText(defaultLine(by, HOLD, "1 h \\d{1,2} min"));
  await expect(page.getByTestId("panel-default")).toHaveAttribute("data-tone", "attention");

  // The star on A, each option with its consequence on its own button, said once; Chat and no Reply.
  await expect(option(page, "A")).toHaveAttribute("data-recommended", "true");
  await expect(option(page, "A").locator(".item-option-mark")).toHaveText("\u2605");
  await expect(option(page, "B")).toHaveAttribute("data-recommended", "false");
  await expect(option(page, "B").locator(".item-option-mark")).toHaveCount(0);
  for (const [key, label, means] of [["A", SHIP, SHIP_MEANS], ["B", HOLD, HOLD_MEANS]] as const) {
    await expect(option(page, key).locator(".item-option-label")).toHaveText(label);
    await expect(option(page, key).locator(".item-option-detail")).toHaveText(means);
  }
  await expect(optionsBlock(page), "the options are said once, on their buttons").toHaveCount(0);
  await expect(page.getByTestId("escape-chat")).toHaveText("Chat");
  await expect(page.getByTestId("escape-chat")).toBeEnabled();
  await expect(page.getByTestId("escape-reply")).toHaveCount(0);

  // The row asks and answers nothing: its session moves on, and the poll leaves with nothing typed.
  later(PROSE, MOVED_ON, { unposted: true });
  await expect(page.getByTestId("item")).toHaveAttribute("data-bar", "resolved", { timeout: ROW_WAIT_MS });
});

test("row2AnAnswerIsRecordedAndReadsInTheHistory", async ({ fresh }, info) => {
  test.setTimeout(ROW_TEST_MS);
  const id = declaredPoll(askOf(2, info.project.name));
  const { page, seen } = await ownDevice(fresh, HOLD_S);
  const line = page.getByTestId("strip-line"), undo = page.getByTestId("strip-undo");
  await open(page, rowOf(page, id));
  const typed = typedIn(PROSE);

  // B, by its label: `Answered Hold . dev-prose` with Undo, then the receipt.
  const saidB = await saidBy(option(page, "B"));
  await option(page, "B").click();
  await expect(line).toHaveText("Answered " + saidB + " \u00B7 " + PROSE);
  await expect(undo).toBeVisible();
  await expect(line).toHaveText(RECORDED, { timeout: RECEIPT_WAIT_MS });
  await expect(undo).toHaveCount(0);
  // The pane's prompt took B's label and nothing else.
  await typedOnce(PROSE, typed, HOLD_TYPED);
  expect(answers(seen)).toEqual([["B", "screen"]]);

  // The History reads the answer, by B's label, and how long it took.
  expect(await historyReason(page, seen, id, saidB)).toMatch(ANSWERED_B);
  await expect(page.locator('[data-testid="history-row"][data-item="' + id + '"]').getByTestId("history-reason")).toHaveText(/^Answered: Hold \u00B7 \d+ s$/);
});

test("row3UndoInsideTheHoldSendsNothing", async ({ fresh }, info) => {
  test.setTimeout(ROW_TEST_MS);
  const id = declaredPoll(askOf(3, info.project.name));
  const { page, seen } = await ownDevice(fresh, HOLD_S);
  const item = page.getByTestId("item");
  await open(page, rowOf(page, id));
  const typed = typedIn(PROSE);

  const saidB = await saidBy(option(page, "B"));
  await option(page, "B").click();
  await expect(page.getByTestId("strip-line")).toHaveText("Answered " + saidB + " \u00B7 " + PROSE);
  const hold = await holdOf(seen, "/answer");
  await page.getByTestId("strip-undo").click();
  // Back on the poll, with its options, and hera says that the hold is cancelled.
  await expect(item).toHaveAttribute("data-item", id, { timeout: WRITE_WAIT_MS });
  await expect(item).toHaveAttribute("data-bar", "options");
  await expect(option(page, "A")).toBeEnabled({ timeout: WRITE_WAIT_MS });
  await expect(option(page, "B")).toBeEnabled();
  await expect.poll(() => seen.responses("DELETE", "/v1/holds/" + hold), { timeout: WRITE_WAIT_MS })
    .toEqual([{ status: 200, json: expect.objectContaining({ state: "cancelled", target: id }) }]);

  // Nothing of the undone answer reaches the pane, once its hold would have ended.
  await page.waitForTimeout(AFTER_HOLD_MS);
  expect(typedIn(PROSE), "the lines typed into dev-prose's pane").toEqual(typed);
  expect(answers(seen)).toEqual([["B", "screen"]]);

  // The poll stands as it stood: its session moves on, and it leaves with nothing typed.
  later(PROSE, MOVED_ON, { unposted: true });
  await expect(item).toHaveAttribute("data-bar", "resolved", { timeout: ROW_WAIT_MS });
  expect(typedIn(PROSE), "the lines typed into dev-prose's pane").toEqual(typed);
});

test("row4ThePollAnsweredFromTheChatsBar", async ({ fresh }, info) => {
  test.setTimeout(ROW_TEST_MS);
  const id = declaredPoll(askOf(4, info.project.name));
  const { page, seen } = await ownDevice(fresh, HOLD_S);
  const line = page.getByTestId("strip-line");
  await open(page, rowOf(page, id));

  // Chat: the poll is pinned in its session's chat, over the composer.
  await chatFromThePoll(page, id);
  const typed = typedIn(PROSE), listed = await agentIds(page);
  // A on that bar, by its label: `Answered Ship . dev-prose`, then the receipt.
  const saidA = await saidBy(pinnedOption(page, id, "A"));
  await pinnedOption(page, id, "A").click();
  await expect(line).toHaveText("Answered " + saidA + " \u00B7 " + PROSE);
  await expect(page.getByTestId("strip-undo")).toBeVisible();
  await expect(line).toHaveText(RECORDED, { timeout: RECEIPT_WAIT_MS });
  expect(answers(seen)).toEqual([["A", "screen"]]);
  // The pane took A's label, and the session's reply joins the chat.
  await typedOnce(PROSE, typed, SHIP_TYPED);
  await expect.poll(async () => (await agentIds(page)).filter((message) => !listed.includes(message)).length,
    { message: "a message of the agent's joins the chat after the answer", timeout: REPLY_WAIT_MS }).toBeGreaterThan(0);
});

test("row5AMessageOfHisOwnAnswersThePollAsText", async ({ fresh }, info) => {
  test.setTimeout(ROW_TEST_MS);
  const id = declaredPoll(askOf(5, info.project.name));
  const { page, seen } = await ownDevice(fresh, HOLD_S);
  await open(page, rowOf(page, id));
  const pinned = await chatFromThePoll(page, id);
  const typed = typedIn(PROSE);

  // A message of his own in the chat: `Message to dev-prose` with Undo.
  await say(page, ROW5_TEXT);
  await expect(page.getByTestId("strip-line")).toHaveText("Message to " + PROSE);
  await expect(page.getByTestId("strip-undo")).toBeVisible();
  // After its hold the pinned poll reads `Answered (text)`, with Next: the panel's own while the panel is whole,
  // and the one under the composer while John writes and the panel is its line alone, which is the same Next
  // (`offersNext` of src/core/chat/questions.ts).
  await expect(pinned).toHaveAttribute("data-bar", "resolved", { timeout: RECEIPT_WAIT_MS });
  await expect(pinned.getByTestId("bar-line")).toHaveText(ANSWERED_TEXT);
  await expect(pinned.getByTestId("option")).toHaveCount(0);
  await expect(pinned.getByTestId("bar-next").or(page.getByTestId("chat-next")).first()).toBeVisible();
  // Only the message reached the pane: the one write to the poll itself is the Chat that opened its session's
  // chat, in the form that types nothing and is held for nothing (C3.3), and no answer was sent.
  await typedOnce(PROSE, typed, "> " + ROW5_TEXT);
  expect(seen.bodies("POST", "/messages").map((body) => member(body, "text"))).toEqual([ROW5_TEXT]);
  expect(itemWrites(seen), "the writes to the poll").toEqual(["/v1/items/" + id + "/chat"]);
  expect(answers(seen)).toEqual([]);

  // The History says the same.
  expect(await historyReason(page, seen, id)).toBe(ANSWERED_TEXT);
});

test("row6ThePollLeavesWhenTheSessionMovesOn", async ({ page, profile }, info) => {
  test.setTimeout(ROW_TEST_MS);
  const id = declaredPoll(askOf(6, info.project.name));
  const seen = watch(profile.context);
  await openStream(page);
  const item = page.getByTestId("item");
  await open(page, rowOf(page, id));
  const typed = typedIn(PROSE);

  // The session says something more: the poll, open on screen, shows why it left, with Next.
  later(PROSE, MOVED_ON, { unposted: true });
  await expect(item).toHaveAttribute("data-bar", "resolved", { timeout: ROW_WAIT_MS });
  await expect(item).toHaveAttribute("data-item", id);
  await expect(page.getByTestId("bar-line")).toHaveText(RESOLVED_IN_SESSION);
  // The options he saw stand as they were, and none takes a press (his word of 2026-12-03).
  await optionsStandInert(page);
  await expect(page.getByTestId("bar-next")).toBeVisible();
  expect(itemWrites(seen), "nothing was written from the page").toEqual([]);
  expect(typedIn(PROSE), "the lines typed into dev-prose's pane").toEqual(typed);

  // The History reads the same line.
  expect(await historyReason(page, seen, id)).toBe(RESOLVED_IN_SESSION);
});

test("row7ADeclaredChatIsBlockingUntilHeReplies", async ({ fresh }, info) => {
  test.setTimeout(ROW_TEST_MS);
  const ask = "Which fixture host takes the canary for " + info.project.name + "?";
  const { page, seen } = await ownDevice(fresh, 0);
  const chat = chatRow(page, PROSE);
  await fleetIsRead(page, seen);
  const before = await syncedBadge(page, seen);
  // What the Inbox lists before the declaration, and whether dev-prose's chat is a row of it already: what ran before
  // this row in the run decides both (a fresh fleet lists that chat in the rest; a spec before this file may leave
  // other chats and notices listed, and that one out).
  const [, listedBefore] = await drawnAndListed(page);
  const wasListed = (await chat.count()) > 0;

  // A question with no options, declared blocking: `CHAT . dev-prose` in the blocking run, counted in hera's badge.
  declare(PROSE, ["--ask", ask, "--blocking"]);
  scan();
  await expect(chat).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(chat).toHaveAttribute("data-run", "blocking", { timeout: ROW_WAIT_MS });
  await expect(chat.getByTestId("row-kind")).toHaveText("CHAT");
  await expect(chat.getByTestId("row-host")).toHaveText("\u00B7 hera");
  expect(await syncedBadge(page, seen), "the sync's badge, one more").toBe(before + 1);
  // The Inbox's own badge counts its rows, whatever their run: the chat's row is one more only where it was none
  // before, and the badge is the number of the rows. Until 2026-12-04 this row looked for the digits of hera's
  // number in the drawn badge, which the two share only where every row but dev-prose's chat is blocking, as on a
  // fresh fleet: with e2e/chat.spec.ts before this file in one run, hera's number was 3 and the badge read 4 or 5.
  await expect.poll(() => drawnAndListed(page), "the Inbox's badge is the number of its rows, the chat's among them")
    .toEqual([listedBefore + (wasListed ? 0 : 1), listedBefore + (wasListed ? 0 : 1)]);

  // The question is the chat's newest message; his message is typed into the pane.
  await openChat(page, PROSE);
  await expect(page.locator('[data-testid="message"][data-from="agent"]').last()).toContainText(ask, { timeout: ROW_WAIT_MS });
  const typed = typedIn(PROSE);
  await say(page, ROW7_TEXT);
  await holdOf(seen, "/messages");
  await typedOnce(PROSE, typed, "> " + ROW7_TEXT);

  // Once the message is sent the chat is in the rest again, and hera's badge one less; the Inbox's own counts the chat's row still.
  await backToTheStream(page);
  await expect(chat).toHaveAttribute("data-run", "rest", { timeout: ROW_WAIT_MS });
  expect(await syncedBadge(page, seen), "the sync's badge, as it was").toBe(before);
  const [drawnAfter, listedAfter] = await drawnAndListed(page);
  expect(drawnAfter, "the Inbox's badge is the number of its rows").toBe(listedAfter);
});

test("row8ADeclarationBesideAMenuIsOneCard", async ({ fresh }, info) => {
  test.setTimeout(ROW_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const { page, seen } = await ownDevice(fresh, HOLD_S);
  // The declaration is the record alone (`--menu`), written before the menu that it stands beside is opened.
  await freshMenu(page, () => {
    declare(MENU, [
      "--menu", "--ask", MENU_QUESTION, "--option", "A|" + STRICT, "--option", "B|" + PERMISSIVE, "--recommended", "B", "--deadline", "30m", "--default", "B",
      "--risky", "--time-sensitive",
    ]);
  });
  // Row 14: the same lines in one column and in three.
  await expect(page.getByTestId("app")).toHaveAttribute("data-layout", phone ? "one" : "three");

  // One row for dev-menu, the menu's own card and no declared item: `POLL !`, time-sensitive, with its deadline.
  const row = question(page, MENU), mark = deadlineMark(row);
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(mark).toHaveText(CLOCK, { timeout: ROW_WAIT_MS });
  const titled = page.getByTestId("row-title").and(page.getByText(MENU, { exact: true }));
  // One row of the session's that is an item's: a row of what was, of a question the session asked before, is no item's and stands until his next act on the list.
  await expect(page.locator('[data-testid="row"][data-item]:is([data-kind="poll"], [data-kind="yesno"])').filter({ has: titled })).toHaveCount(1);
  await expect(row).toHaveAttribute("data-item", /^qna:/);
  await expect(page.locator('[data-testid="row"][data-item^="ask:"]').filter({ has: titled })).toHaveCount(0);
  await expect(row.getByTestId("row-kind")).toHaveText("POLL");
  await expect(row.getByTestId("row-bang")).toHaveText("!");
  await expect(row.locator('[data-testid="row-mark"]').filter({ hasText: /^time-sensitive$/ })).toHaveCount(1);
  const by = (await mark.textContent()) ?? "";

  // On its screen: the default line, the star where the fixture menu marks its own option (C8.12), Reply and Chat.
  const id = await open(page, row);
  if (!phone) await expect(row, "the row stands in the list beside its item").toBeVisible();
  await expect(page.getByTestId("item-header")).toHaveText(/^POLL ! \u00B7 dev-menu \u00B7 hera \u00B7 /);
  await expect(page.getByTestId("panel-question")).toHaveText(MENU_QUESTION);
  await expect(page.getByTestId("panel-default")).toHaveText(defaultLine(by, PERMISSIVE, "\\d{1,2} min"));
  await expect(option(page, "1")).toHaveAttribute("data-recommended", "true");
  await expect(option(page, "1").locator(".item-option-label")).toContainText(STRICT);
  await expect(option(page, "2")).toHaveAttribute("data-recommended", "false");
  await expect(option(page, "2").locator(".item-option-label")).toHaveText(PERMISSIVE);
  await expect(page.getByTestId("escape-reply")).toBeEnabled();
  await expect(page.getByTestId("escape-chat")).toBeEnabled();

  // An option answers as before: `Answered Permissive . dev-menu`, then the receipt, and the pane moves on.
  const line = page.getByTestId("strip-line");
  await option(page, "2").click();
  await expect(line).toHaveText("Answered " + PERMISSIVE + " \u00B7 " + MENU);
  await expect(page.getByTestId("strip-undo")).toBeVisible();
  await expect(line).toHaveText(RECORDED, { timeout: RECEIPT_WAIT_MS });
  await paneHolds(MENU, PERMISSIVE_TAKEN);
  expect(itemWrites(seen), "the one write, to the menu's card").toEqual(["/v1/items/" + id + "/answer"]);
  expect(answers(seen)).toEqual([["2", "screen"]]);
});

test("row9AMenuAnsweredInThePaneLeavesByThatLine", async ({ page, profile }) => {
  test.setTimeout(ROW_TEST_MS);
  const seen = watch(profile.context);
  await openStream(page);
  await freshMenu(page);
  const item = page.getByTestId("item");
  const id = await openItem(page, MENU);

  // The menu is answered in its pane, once hera has listed the session at it, and the card is left alone. The
  // fleet's loop is held still meanwhile, so that no pass of the scanner falls between the keys and hera's own read
  // of the session, as none fell in the native run: a pass that found no question there first would close the card
  // `Question gone`.
  await page.waitForTimeout(LISTED_WAIT_MS);
  pauseLoop();
  try {
    paneKeys(MENU, ["1", "Enter"]);
    await expect(item).toHaveAttribute("data-bar", "resolved", { timeout: ROW_WAIT_MS });
  } finally {
    resumeLoop();
  }
  // Open on screen, the card shows the line with Next, and no option takes a tap: each stands as it was, disabled (his word of 2026-12-03).
  await expect(item).toHaveAttribute("data-item", id);
  await expect(page.getByTestId("bar-line")).toHaveText(ANSWERED_IN_PANE);
  await optionsStandInert(page);
  await expect(page.getByTestId("bar-next")).toBeVisible();
  await paneHolds(MENU, STRICT_TAKEN);
  expect(itemWrites(seen), "nothing was written from the page").toEqual([]);

  // Its History row reads the same line, and the row has left the stream.
  expect(await historyReason(page, seen, id)).toMatch(ANSWERED_IN_PANE);
  await page.getByTestId("nav-stream").click();
  await expect(page.getByTestId("stream")).toBeVisible();
  await expect(rowOf(page, id)).toHaveCount(0, { timeout: ROW_WAIT_MS });
});

// Row 10, as a browser's run can hold it without placing its tap against hera's ticks (W7's Task 40); the race it
// still runs is said at this comment's end. The native row read `Not sent: already answered in the pane`, "as
// timing allows": that line is hera's when its own read of the session
// (C1.8's rule 7) finds the menu answered inside the hold, a read that hera makes at a listing's or a minute's
// pace, which no test places inside a hold but by timing its tap against hera's ticks. What this row stages is the
// other evidence that ends such a card, which a test lays by itself: a pass of the scanner that finds no question
// in the pane (rule 3). The device's hold is doubled, to 10 s. Option 2 is tapped, `Answered Permissive . dev-menu`, and
// hera holds it. Then, with the fleet's loop held still, so that the one pass is the row's own, and with the run's
// gateway stopped where it stands, so that no tick of hera's falls between the pane's answer and that pass, `1`
// and Enter go into the pane and one pass is made; hera goes on, and its next tick, which begins inside the hold,
// reads the pass, closes the card `Question gone` and drops the held tap: the strip reads `Not sent`, alone, the
// drop of a hold whose card left with no winner. Nothing of the tap reaches the pane, which shows its own answer
// and is typed nothing more once the hold's time is over; the one answer sent is the tap; and the History's row
// reads `Question gone`, as served. Without the stopped gateway a tick that fell inside the pass's seconds read the
// session first, where a listing had just shown it out of its menu, and the card left `Answered at the terminal`
// (web/README.md, "Phase 2D's run, in the browser").
//
// The race that is left (the whole-branch review's E15): the stopped gateway moves the row's race with hera's clock
// and does not end it. The hold's 10 s are the machine's and run on while hera is stopped, and everything between
// the 202 and `resumeGateway` must end inside them with time to spare: the keys into the pane, the wait for the
// pane's answer (20 s at the most) and the one pass (`dev-fleet scan`, some 3 to 4 s at a quiet load and 120 s at
// the most). hera applies its holds by a loop of its own, every 0.25 s, apart from its ticks
// (gateway/agent_inbox/holds.py, `run`, POLL_S): where the gateway goes on with the hold already due, that loop's
// first look begins the tap before any tick has read the pass, and the strip then reads the outcome of a tap
// that was applied, the router's refusal of it for one (`That question changed or was answered locally. No input
// sent.`, which the row's first form read), and not `Not sent`. The row then fails at the strip's line below, and
// nothing in the failure says that the pass outlasted the hold: under a heavy load, look at how long the scan
// took before the row is called a defect. No such miss has been seen.
test("row10ATapInsideItsHoldIsNotSentOnceAPassFindsItsQuestionGone", async ({ fresh, guard, browserName }) => {
  test.setTimeout(ROW_TEST_MS);
  const { page, seen } = await ownDevice(fresh, HOLD_S);
  // The hold doubled, by Settings' own control.
  await openSettings(page);
  await page.getByTestId("double-hold").check();
  await expect(page.getByTestId("double-hold")).toBeChecked();
  await toTheStream(page);
  await freshMenu(page);
  const strip = page.getByTestId("strip-line");
  const id = await openItem(page, MENU);

  pauseLoop();
  try {
    await page.waitForTimeout(LOOP_STILL_MS);
    const taken = page.waitForResponse((answer) => answer.request().method() === "POST" && new URL(answer.url()).pathname === "/v1/items/" + id + "/answer", { timeout: WRITE_WAIT_MS });
    // An answer that never comes is reported where it is awaited, below.
    taken.catch(() => undefined);
    // The tap, held for 10 s.
    await option(page, "2").click();
    await expect(strip).toHaveText("Answered " + PERMISSIVE + " \u00B7 " + MENU);
    expect((await taken).status(), "hera took the tap, and holds it").toBe(202);
    expect(seen.bodies("POST", "/answer"), "the tap, under the doubled hold").toEqual([expect.objectContaining({ choice: "2", path: "screen", hold_ms: DOUBLED_HOLD_MS })]);
    // Inside that hold, with hera stopped where it stands: the menu answered in its pane, and the one pass, which finds no question there.
    pauseGateway();
    try {
      paneKeys(MENU, ["1", "Enter"]);
      await paneHolds(MENU, STRICT_TAKEN);
      scan();
    } finally {
      resumeGateway();
    }
    // hera's next tick reads the pass and drops the hold: the strip's line changes, to that drop's.
    await expect(strip, "the strip's line changes once hera has dropped the hold").not.toHaveText("Answered " + PERMISSIVE + " \u00B7 " + MENU, { timeout: DOUBLED_HOLD_MS + RECORDED_WAIT_MS });
    expect(await strip.textContent(), "the strip's line, by hera's dropped hold").toBe(NOT_SENT);
  } finally {
    resumeLoop();
  }
  // Nothing of the tap reaches the pane: it shows the pane's own answer, and what it was typed stays as it is once the hold's time is over.
  await paneHolds(MENU, STRICT_TAKEN);
  const typed = typedIn(MENU);
  await page.waitForTimeout(AFTER_DOUBLED_HOLD_MS);
  await paneHolds(MENU, STRICT_TAKEN);
  expect(typedIn(MENU), "the lines typed into dev-menu's pane").toEqual(typed);
  expect(answers(seen), "the one answer, the tap").toEqual([["2", "screen"]]);
  // The card left by the pass, and its History row says so.
  expect(await historyReason(page, seen, id)).toBe(QUESTION_GONE);
  // Settings was drawn once.
  await takeSettingsReports(guard, browserName, 1);
});

test("row11AHoldIsANoticeAndItsEndReadsInTheHistory", async ({ page, profile }) => {
  test.setTimeout(ROW_TEST_MS);
  const seen = watch(profile.context);
  // A hold that begins now: whatever hold a test before left is ended first.
  setFleet([LIMITED, "hold=none"]);
  scan();
  try {
    await openStream(page);
    const before = await syncedBadge(page, seen);
    setFleet([LIMITED, "hold=" + HOLD_REASON]);
    scan();

    // `NOTICE . dev-limited . hera` in the rest, its text the hold's reason and hera's own tail, not in the badge.
    const notice = page.locator('[data-testid="row"][data-item][data-kind="notice"]').filter({ hasText: HOLD_REASON }).last();
    await expect(notice).toBeVisible({ timeout: ROW_WAIT_MS });
    await expect(notice).toHaveAttribute("data-run", "rest");
    await expect(notice.getByTestId("row-kind")).toHaveText("NOTICE");
    await expect(notice.getByTestId("row-title")).toHaveText(LIMITED);
    await expect(notice.getByTestId("row-host")).toHaveText("\u00B7 hera");
    await expect(notice.getByTestId("row-line")).toHaveText(HOLD_REASON + HOLD_TAIL);
    expect(await syncedBadge(page, seen), "the sync's badge, unchanged").toBe(before);

    // Chat opens the session's chat, and leaving it writes nothing more.
    const id = await open(page, notice, "notice");
    await expect(page.getByTestId("item-status")).toHaveText(/^since \d\d:\d\d$/);
    await expect(page.getByTestId("bar-next")).toBeVisible();
    await page.getByTestId("escape-chat").click();
    await expect(page.locator('[data-testid="chat"][data-listed="true"]'), "the chat of dev-limited, listed").toBeVisible({ timeout: WRITE_WAIT_MS });
    await expect(page.getByTestId("chat-title")).toHaveText(LIMITED);
    await page.getByTestId("chat-back").click();
    await expect(page.getByTestId("item")).toHaveAttribute("data-item", id);

    // The hold ends, and a pass finds it ended: the History reads when.
    setFleet([LIMITED, "hold=none"]);
    scan();
    await expect(page.getByTestId("item")).toHaveAttribute("data-bar", "resolved", { timeout: ROW_WAIT_MS });
    expect(await historyReason(page, seen, id)).toMatch(HOLD_ENDED);
    // The one write to the notice is the Chat that opened its session's chat, in the form that types nothing (C3.3).
    expect(itemWrites(seen), "the writes to the notice").toEqual(["/v1/items/" + id + "/chat"]);
  } finally {
    try {
      setFleet([LIMITED, "hold=none"]);
    } finally {
      restoreFleet();
    }
  }
});

test("row12TheStewardsQuestion", async ({ page, profile }) => {
  test.setTimeout(ROW_TEST_MS);
  const seen = watch(profile.context);
  await openStream(page);
  // The Inbox lists no row of a steward's question (J125 and J131, John's word: "Just omit all conductor and steward messages altogether"): its
  // page is opened by the link to its tag, as a notification's link opens it.
  await expect(question(page, STEWARD), "no row of the steward's question").toHaveCount(0);
  expect(await openByLink(page, STEWARD_QUESTION)).toBe(STEWARD_QUESTION);
  await expect(page.getByTestId("item-status")).toHaveText(STEWARD_STATUS);

  // The star on A, and each option's consequence on its own button, its first line, as hera served the item.
  await expect(option(page, "A")).toHaveAttribute("data-recommended", "true");
  await expect(option(page, "A").locator(".item-option-mark")).toHaveText("\u2605");
  await expect.poll(() => seen.responses("GET", "/v1/items/" + STEWARD_QUESTION).length, { message: "the question was read whole", timeout: ACT_WAIT_MS }).toBeGreaterThan(0);
  const served: unknown = member(member(seen.responses("GET", "/v1/items/" + STEWARD_QUESTION).at(-1)?.json, "item"), "options");
  const options: unknown[] = Array.isArray(served) ? served : [];
  expect(options.length, "the options that hera served").toBeGreaterThanOrEqual(2);
  for (const one of options) {
    const key = String(member(one, "key")), label = String(member(one, "label")), means = member(one, "description");
    expect(typeof means === "string" && means !== "", "option " + key + " has a consequence").toBe(true);
    await expect(option(page, key).locator(".item-option-label")).toHaveText(label);
    await expect(option(page, key).locator(".item-option-detail")).toHaveText(firstLine(String(means)));
    await expect(option(page, key)).toHaveAttribute("data-recommended", key === "A" ? "true" : "false");
  }
  await expect(optionsBlock(page), "the options are said once, on their buttons").toHaveCount(0);
  // Nothing is answered here: the question is asked once for a fleet.
  expect(itemWrites(seen), "nothing was written to any item").toEqual([]);
});

test("row13APositronPollIsFetchedAndFetchedAgain", async ({ fresh }) => {
  test.setTimeout(ROW_TEST_MS);
  const { id, at } = positronPoll();
  const { page, seen } = await pairedDevice(fresh);
  // The row's read of its text is held back from the row's first drawing on.
  const rowReads = await holdBack(page, rowReadsOf(id));
  await openStream(page);
  const row = rowOf(page, id), title = row.getByTestId("row-title"), line = row.getByTestId("row-line"), item = page.getByTestId("item");

  // The row `POLL . Positron item . hera`, with no line of its question, until its own read is in.
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  await row.scrollIntoViewIfNeeded();
  await expect.poll(rowReads.asked, { message: "the row asks for its text", timeout: ROW_WAIT_MS }).toBeGreaterThan(0);
  await expect(row.getByTestId("row-kind")).toHaveText("POLL");
  await expect(row.getByTestId("row-bang")).toHaveCount(0);
  await expect(title).toHaveText(POSITRON_ITEM);
  await expect(row.getByTestId("row-host")).toHaveText("\u00B7 hera");
  await expect(line).toHaveCount(0);
  // After it the row reads its session and its question, as the native run saw it, once hera has said the question twice.
  rowReads.letGo();
  await expect(title).toHaveText(POSITRON, { timeout: TEXT_WAIT_MS });
  await page.waitForTimeout(Math.max(0, at + SECOND_WORD_MS - Date.now()));
  await expect(title).toHaveText(POSITRON, { timeout: ROW_WAIT_MS });
  await expect(line).toHaveText(POSITRON_ASK);

  // Its screen stands under the title `Positron item`, with its text.
  await open(page, row);
  await expect(item).toHaveAttribute("data-positron", "true");
  await expect(page).toHaveTitle(POSITRON_ITEM);
  await expect(page.getByTestId("panel-question")).toHaveText(POSITRON_ASK);
  await expect(page.getByTestId("item-asker")).toHaveText(POSITRON);

  // Hidden and visible again: the text is fetched again, under the same title.
  await hiddenAndShownAgain(page, seen, id);
  await expect(page).toHaveTitle(POSITRON_ITEM);

  // The row's question is answered, so that no declaration of it stands: the pane takes A's label.
  const typed = typedIn(POSITRON);
  await option(page, "A").click();
  await holdOf(seen, "/v1/items/" + id + "/answer");
  await typedOnce(POSITRON, typed, RETRY_TYPED);
});

test("row15NothingOfThePositronPollIsInAnyStore", async ({ fresh }) => {
  test.setTimeout(ROW_TEST_MS);
  const { id, at } = positronPoll();
  const { page, seen } = await pairedDevice(fresh);
  await openStream(page);
  const row = rowOf(page, id), title = row.getByTestId("row-title");

  // Row 13's flow: the row with its text, the item's screen, and the text fetched again after the page was hidden.
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  await row.scrollIntoViewIfNeeded();
  await expect(title).toHaveText(POSITRON, { timeout: ROW_WAIT_MS });
  await page.waitForTimeout(Math.max(0, at + SECOND_WORD_MS - Date.now()));
  await expect(title).toHaveText(POSITRON, { timeout: ROW_WAIT_MS });
  await open(page, row);
  await expect(page.getByTestId("panel-question")).toHaveText(POSITRON_ASK);
  for (const [key, label, means] of [["A", RETRY, RETRY_MEANS], ["B", SKIP, SKIP_MEANS]] as const) {
    await expect(option(page, key).locator(".item-option-label")).toHaveText(label);
    await expect(option(page, key).locator(".item-option-detail")).toHaveText(means);
  }
  await hiddenAndShownAgain(page, seen, id);

  // With the text on screen, nothing the page keeps holds the declared ask, a label, a consequence or the session:
  // the item is kept withheld.
  const kept = await dump(page);
  for (const text of [POSITRON_ASK, RETRY, SKIP, RETRY_MEANS, SKIP_MEANS, POSITRON]) expect(kept.includes(text), "what the page keeps holds: " + text).toBe(false);
  const parsed: unknown = JSON.parse(kept);
  const records = namedBy(member(parsed, "stores"), id);
  expect(records.length, "the records that the page keeps of the item").toBeGreaterThan(0);
  for (const record of records) expect(member(record, "withheld"), "a kept record of the item is withheld").toBe(true);
  const journalled = journalOf(parsed);

  // The row's question is answered, so that no declaration of it stands: the pane takes A's label.
  const typed = typedIn(POSITRON);
  await option(page, "A").click();
  await holdOf(seen, "/v1/items/" + id + "/answer");
  // Once hera has taken the answer: of an answer to a Positron item the page keeps its random id and its time, in
  // its journal, and nothing else (John's ruling J43). The journal has one row more, under the id that the answer
  // was signed and sent with, whose value is its kind and its time and no other member; and the item's texts are
  // still in nothing the page keeps.
  const answerId = member(seen.bodies("POST", "/v1/items/" + id + "/answer")[0], "answer_id");
  expect(typeof answerId, "the id the answer was sent under").toBe("string");
  const after = await dump(page);
  const before = journalled.map((row) => member(row, "key"));
  expect(journalOf(JSON.parse(after)).filter((row) => !before.includes(member(row, "key"))), "the rows that the answer added to the journal")
    .toStrictEqual([{ key: answerId, value: { kind: SIGNED_AS_AN_ANSWER, at: expect.any(Number) } }]);
  for (const text of [POSITRON_ASK, RETRY, SKIP, RETRY_MEANS, SKIP_MEANS, POSITRON]) expect(after.includes(text), "what the page keeps after the answer holds: " + text).toBe(false);
  await typedOnce(POSITRON, typed, RETRY_TYPED);
});
