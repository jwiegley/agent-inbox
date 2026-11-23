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
// hold that the pane's answer overtakes; a hold, which is a notice, and its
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
// reads `Answered in the pane`; and a default line ends with the time left,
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
// (rows 9 and 10). Where row 10's first staging misses hera's read, it
// stages once more, on the same device: one tap more, which the router
// refused, and one menu more answered in its pane; where the second misses
// it too the row fails, and its failure says what each staging measured and
// the machine's load, by which timing is told from a fault. It leaves
// dev-menu at its prompt with no card, no hold on dev-limited, the steward's
// question open and unanswered, and no declared question standing.
import { loadavg } from "node:os";
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { expect, LIVE_WAIT_MS, pairIn, test } from "./fixtures";
import { openHistory, syncNow } from "./support/appPage";
import { agentIds, chatRow, openChat, ownDevice, say } from "./support/chat";
import { readEnv } from "./support/env";
import {
  answerMenuInThePane, declare, later, openForm, paneHolds, paneKeys, pauseLoop, resumeLoop, scan, STRICT_TAKEN, typedIn, typedOnce,
} from "./support/fleet";
import { openFleet, restoreFleet, setFleet } from "./support/fleetPage";
import { uniqueName } from "./support/gateway";
import {
  ACT_WAIT_MS, backToTheStream, dump, HOLD_S, itemWrites, member, open, openItem, openStream, option, question, RECORDED_WAIT_MS, ROW_WAIT_MS, rowOf,
  setVisibility, watch, WRITE_WAIT_MS,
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
const ANSWERED_IN_PANE = /^Answered in the pane(?:: \S+)?$/;
const OVERTAKEN = /^Not sent: already answered in the pane(?: \(\S+\))?$/;
// The router's refusal of a tap for a question that its pane has answered (C8.2): what the strip reads where a hold
// ran out before hera had read the session again. Row 10 takes it for a staging that missed, never for its line.
const CHANGED = /^That question changed or was answered locally\. No input sent\.$/;
// A held tap that was not sent, by either of the two.
const NOT_SENT = new RegExp(OVERTAKEN.source + "|" + CHANGED.source);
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
// How long after an Undo, and after a hold that was dropped, a pane is read again: longer than the hold.
const AFTER_HOLD_MS = 8_000;
// How long row 9's card stands before its menu is answered in the pane. hera lists its own sessions every 10 s and
// judges its cards every 5 s (LOCAL_PERIOD_S of gateway/agent_inbox/readers/catalog.py, TICK_S of engine.py), and
// it reads a card's session at once only at the first listing that shows the session out of its menu after one
// that showed it there (C1.8's rule 7, `_transcript_watch` of withdrawal.py); a menu answered before any listing
// showed it is read at the rule's own pace, once a minute.
const LISTED_WAIT_MS = 15_000;
// That pace, by which row 10 places its tap: hera reads the session of a card that waits at its menu again at the
// first of its ticks that begins a minute or more after its last read of that session, a tick begins every 5 s,
// and a card's first read is made in the tick that brings the card (WATCH_S of withdrawal.py and TICK_S of
// engine.py, each as the gateway has it).
const WATCH_MS = 60_000;
const TICK_MS = 5_000;
// How long before the tick of that read row 10 taps, so that the read falls inside the tap's hold of HOLD_S with
// room on both sides: in the runs that were timed, at loads of 15 to 37, the pane was answered 0.1 s after the
// tap, once hera held it, and hera had read the session and dropped the hold 0.6 s after its tick began.
const TAP_BEFORE_READ_MS = 2_000;
// How long before the tap hera's clock is read once more: a tick that ran long moves every tick after it.
const CLOCK_BEFORE_TAP_MS = 8_000;
// How long before the tap the fleet's loop is stopped, which gives a pass that it had just begun time to end
// before the pane is answered.
const LOOP_STILL_MS = 3_000;
// How often row 10 stages its tap at the most. The staging is a race with hera's own clock, "as timing allows" in
// the native row's words: where hera's read missed the hold, the strip reads the router's refusal, and the row
// stages once more before it says that the line did not come.
const STAGINGS = 2;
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

// One option of the scrolling Options block, by its key.
function listedOption(page: Page, key: string): Locator {
  return page.getByTestId("item-options").locator('li[data-key="' + key + '"]');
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
// text that hera's page of the history served for that item, byte for byte, and is given back.
async function historyReason(page: Page, seen: Watched, id: string): Promise<string> {
  await openHistory(page);
  const row = page.locator('[data-testid="history-row"][data-item="' + id + '"]');
  await expect(row, "the item's row of the History").toBeVisible({ timeout: ROW_WAIT_MS });
  await expect.poll(() => servedReason(seen, id), { message: "a page of the history that hera served holds the item", timeout: ACT_WAIT_MS }).not.toBeNull();
  const served = servedReason(seen, id) ?? "";
  expect(await row.getByTestId("history-reason").textContent(), "the row's reason is the served one").toBe(served);
  return served;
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

// When hera's newest tick began, in milliseconds, by hera's own clock, which is this machine's: the Fleet's
// snapshot serves it as the time of its stewards' files, which hera reads at each tick as of the tick's beginning
// (C3.7's `sources.stewards.as_of`; `FleetCollector.feed` of gateway/agent_inbox/fleet.py). `fleetPage` shows the
// Fleet and `served` notes what its context is answered: the page is told that it is hidden and shown again, at
// which it reads the snapshot anew.
async function newestTick(fleetPage: Page, served: Watched): Promise<number> {
  const snapshots = (): unknown[] => served.responses("GET", "/v1/fleet").filter((answer) => answer.status === 200).map((answer) => answer.json);
  const before = snapshots().length;
  await setVisibility(fleetPage, "hidden");
  await setVisibility(fleetPage, "visible");
  await expect.poll(() => snapshots().length, { message: "hera served the Fleet's snapshot again", timeout: LIVE_WAIT_MS }).toBeGreaterThan(before);
  const began = member(member(member(snapshots().at(-1), "sources"), "stewards"), "as_of");
  if (typeof began !== "string") throw new Error("the Fleet's snapshot names no time for hera's newest tick");
  return Date.parse(began);
}

// Waits until this machine's clock reads `at`, in milliseconds; not at all where it reads later already.
async function until(page: Page, at: number): Promise<void> {
  await page.waitForTimeout(Math.max(0, at - Date.now()));
}

// What one staging of row 10 came to: the card's id and the strip's line once the tap was not sent; and what it
// measured, each a time of this machine's clock in milliseconds: when the tap was made, the tick of hera's read
// that it aimed at, and when the strip was seen to have changed to that line.
interface Staged { id: string; line: string; tappedAt: number; readAt: number; changedAt: number }

// A time of this machine's clock as its hour, minute, second and millisecond, in UTC.
function clockOf(at: number): string {
  return new Date(at).toISOString().slice(11, 23);
}

// What the stagings measured and the machine's load now, for the row's failure: a strip that changed long after
// the tick it aimed at, or a tap that came late for it, under a high load, is the race with hera's clock lost; a
// line that never was the row's own with the times as they were placed is a fault.
function measured(stagings: readonly Staged[]): string {
  const each = stagings.map((staged, turn) => "staging " + String(turn + 1) + " read `" + staged.line + "`: tapped at " + clockOf(staged.tappedAt) + ", "
    + String(staged.readAt - staged.tappedAt) + " ms before the tick it aimed at (" + clockOf(staged.readAt) + "), and the strip had changed "
    + String(staged.changedAt - staged.tappedAt) + " ms after the tap, " + String(staged.changedAt - staged.readAt) + " ms after that tick");
  return [...each, "the machine's load, over 1, 5 and 15 minutes: " + loadavg().map((load) => load.toFixed(1)).join(" ")].join("; ");
}

// One staging of row 10, on `page`, which stands at the stream under a hold of HOLD_S: a fresh menu of dev-menu's,
// its card opened; option 2 tapped TAP_BEFORE_READ_MS before the tick in which hera reads the card's session again
// (WATCH_MS); and, once hera holds the tap, the menu answered in its pane. The card's id, and the strip's line once
// the tap was not sent: OVERTAKEN where hera's read fell inside the hold, as it is placed to, and CHANGED where
// the hold ran out first; with what the staging measured. The fleet's loop is held still from before the tap until
// the strip has its line, so that no pass of the scanner finds the question gone between the pane's answer and
// hera's read (as in row 9).
async function tapBeforeHerasRead(page: Page, fleetPage: Page, served: Watched): Promise<Staged> {
  const strip = page.getByTestId("strip-line");
  await freshMenu(page);
  const card = question(page, MENU);
  await card.waitFor({ state: "visible", timeout: ROW_WAIT_MS });
  const cameAt = Date.now();
  const id = await open(page, card);
  // The tick that brought the card is the last one that began before the card came: hera tells of a tick's writes
  // at its end. Its read of the session falls due a minute after that tick began.
  const tick = await newestTick(fleetPage, served);
  const brought = tick + TICK_MS * Math.floor((cameAt - tick) / TICK_MS);
  await until(page, brought + WATCH_MS - TAP_BEFORE_READ_MS - CLOCK_BEFORE_TAP_MS);
  // The tick of the read, counted on from the newest tick: the first to begin a minute or more after the tick
  // that brought the card.
  const newest = await newestTick(fleetPage, served);
  const readAt = newest + TICK_MS * Math.ceil((brought + WATCH_MS - newest) / TICK_MS);
  await until(page, readAt - TAP_BEFORE_READ_MS - LOOP_STILL_MS);
  pauseLoop();
  try {
    await until(page, readAt - TAP_BEFORE_READ_MS);
    const taken = page.waitForResponse((answer) => answer.request().method() === "POST" && new URL(answer.url()).pathname === "/v1/items/" + id + "/answer", { timeout: WRITE_WAIT_MS });
    // An answer that never comes is reported where it is awaited, below.
    taken.catch(() => undefined);
    // The tap, held for 5 s; then, inside that hold, the menu is answered in its pane.
    await option(page, "2").click();
    const tappedAt = Date.now();
    await expect(strip).toHaveText("Answered 2 \u00B7 " + MENU);
    expect((await taken).status(), "hera took the tap, and holds it").toBe(202);
    paneKeys(MENU, ["1", "Enter"]);
    await expect(strip).toHaveText(NOT_SENT, { timeout: RECEIPT_WAIT_MS });
    const changedAt = Date.now();
    return { id, line: (await strip.textContent()) ?? "", tappedAt, readAt, changedAt };
  } finally {
    resumeLoop();
  }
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

  // The star on A, each option with its consequence, Chat and no Reply.
  await expect(option(page, "A")).toHaveAttribute("data-recommended", "true");
  await expect(option(page, "A").locator(".item-option-mark")).toHaveText("\u2605");
  await expect(option(page, "B")).toHaveAttribute("data-recommended", "false");
  await expect(option(page, "B").locator(".item-option-mark")).toHaveCount(0);
  for (const [key, label, means] of [["A", SHIP, SHIP_MEANS], ["B", HOLD, HOLD_MEANS]] as const) {
    await expect(option(page, key).locator(".item-option-label")).toHaveText(label);
    await expect(listedOption(page, key).locator(".item-option-label")).toHaveText(label);
    await expect(listedOption(page, key).locator(".item-option-detail")).toHaveText(means);
  }
  await expect(listedOption(page, "A").locator(".item-option-mark")).toHaveCount(1);
  await expect(listedOption(page, "B").locator(".item-option-mark")).toHaveCount(0);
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

  // B: `Answered B . dev-prose` with Undo, then the receipt.
  await option(page, "B").click();
  await expect(line).toHaveText("Answered B \u00B7 " + PROSE);
  await expect(undo).toBeVisible();
  await expect(line).toHaveText(RECORDED, { timeout: RECEIPT_WAIT_MS });
  await expect(undo).toHaveCount(0);
  // The pane's prompt took B's label and nothing else.
  await typedOnce(PROSE, typed, HOLD_TYPED);
  expect(answers(seen)).toEqual([["B", "screen"]]);

  // The History reads the answer, and how long it took.
  expect(await historyReason(page, seen, id)).toMatch(ANSWERED_B);
});

test("row3UndoInsideTheHoldSendsNothing", async ({ fresh }, info) => {
  test.setTimeout(ROW_TEST_MS);
  const id = declaredPoll(askOf(3, info.project.name));
  const { page, seen } = await ownDevice(fresh, HOLD_S);
  const item = page.getByTestId("item");
  await open(page, rowOf(page, id));
  const typed = typedIn(PROSE);

  await option(page, "B").click();
  await expect(page.getByTestId("strip-line")).toHaveText("Answered B \u00B7 " + PROSE);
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
  // A on that bar: `Answered A . dev-prose`, then the receipt.
  await pinnedOption(page, id, "A").click();
  await expect(line).toHaveText("Answered A \u00B7 " + PROSE);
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
  await expect(page.getByTestId("option")).toHaveCount(0);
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
  const chat = chatRow(page, PROSE), badge = page.getByTestId("nav-badge-stream");
  const before = await syncedBadge(page, seen);

  // A question with no options, declared blocking: `CHAT . dev-prose` in the blocking run, counted in the badge.
  declare(PROSE, ["--ask", ask, "--blocking"]);
  scan();
  await expect(chat).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(chat).toHaveAttribute("data-run", "blocking", { timeout: ROW_WAIT_MS });
  await expect(chat.getByTestId("row-kind")).toHaveText("CHAT");
  await expect(chat.getByTestId("row-host")).toHaveText("\u00B7 hera");
  expect(await syncedBadge(page, seen), "the sync's badge, one more").toBe(before + 1);
  await expect(badge).toContainText(String(before + 1));

  // The question is the chat's newest message; his message is typed into the pane.
  await openChat(page, PROSE);
  await expect(page.locator('[data-testid="message"][data-from="agent"]').last()).toContainText(ask, { timeout: ROW_WAIT_MS });
  const typed = typedIn(PROSE);
  await say(page, ROW7_TEXT);
  await holdOf(seen, "/messages");
  await typedOnce(PROSE, typed, "> " + ROW7_TEXT);

  // Once the message is sent the chat is in the rest again, and the badge one less.
  await backToTheStream(page);
  await expect(chat).toHaveAttribute("data-run", "rest", { timeout: ROW_WAIT_MS });
  expect(await syncedBadge(page, seen), "the sync's badge, as it was").toBe(before);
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
  await expect(page.locator('[data-testid="row"]:is([data-kind="poll"], [data-kind="yesno"])').filter({ has: titled })).toHaveCount(1);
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

  // An option answers as before: `Answered 2 . dev-menu`, then the receipt, and the pane moves on.
  const line = page.getByTestId("strip-line");
  await option(page, "2").click();
  await expect(line).toHaveText("Answered 2 \u00B7 " + MENU);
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
  // Open on screen, the card shows the line with Next, and no option is left to tap.
  await expect(item).toHaveAttribute("data-item", id);
  await expect(page.getByTestId("bar-line")).toHaveText(ANSWERED_IN_PANE);
  await expect(page.getByTestId("option")).toHaveCount(0);
  await expect(page.getByTestId("bar-next")).toBeVisible();
  await paneHolds(MENU, STRICT_TAKEN);
  expect(itemWrites(seen), "nothing was written from the page").toEqual([]);

  // Its History row reads the same line, and the row has left the stream.
  expect(await historyReason(page, seen, id)).toMatch(ANSWERED_IN_PANE);
  await page.getByTestId("nav-stream").click();
  await expect(page.getByTestId("stream")).toBeVisible();
  await expect(rowOf(page, id)).toHaveCount(0, { timeout: ROW_WAIT_MS });
});

test("row10ATapInsideItsHoldAfterThePaneAnswered", async ({ fresh, page: fleetPage, profile }) => {
  test.setTimeout(ROW_TEST_MS);
  // hera's clock is read from the Fleet, on the worker's own page: the row's own device stays on its card.
  const served = watch(profile.context);
  await openFleet(fleetPage);
  const { page, seen } = await ownDevice(fresh, HOLD_S);

  // The tap inside its hold, and the pane's answer inside that hold, placed where hera reads the session again
  // before the hold has run out: hera then drops the hold, and the strip says why. Where a staging read the
  // router's refusal instead, the row stages once more, from the stream; which line each staging read is noted
  // with the test, and the row's own line is the only one it passes on. Where the last staging missed it too, the
  // failure carries what each staging measured and the machine's load.
  const stagings: Staged[] = [];
  let id = "";
  while (stagings.length < STAGINGS && !OVERTAKEN.test(stagings.at(-1)?.line ?? "")) {
    if (stagings.length > 0) {
      await page.getByTestId("nav-stream").click();
      await expect(page.getByTestId("stream")).toBeVisible();
    }
    const staged = await tapBeforeHerasRead(page, fleetPage, served);
    id = staged.id;
    stagings.push(staged);
  }
  const lines = stagings.map((staged) => staged.line);
  test.info().annotations.push({ type: "the strip's line, at each staging", description: lines.join(" | ") });
  expect(lines.at(-1), "the strip's line, by hera's dropped hold; " + measured(stagings)).toMatch(OVERTAKEN);
  // Nothing of a tap reaches the pane: it shows the pane's own answer, and what it was typed stays as it is.
  await paneHolds(MENU, STRICT_TAKEN);
  const typed = typedIn(MENU);
  await page.waitForTimeout(AFTER_HOLD_MS);
  await paneHolds(MENU, STRICT_TAKEN);
  expect(typedIn(MENU), "the lines typed into dev-menu's pane").toEqual(typed);
  expect(answers(seen), "one tap at each staging").toEqual(lines.map(() => ["2", "screen"]));
  // The card left as the pane's own answer, and its History row says so.
  expect(await historyReason(page, seen, id)).toMatch(ANSWERED_IN_PANE);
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
    const notice = page.locator('[data-testid="row"][data-kind="notice"]').filter({ hasText: HOLD_REASON }).last();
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
  expect(await openItem(page, STEWARD)).toBe(STEWARD_QUESTION);
  await expect(page.getByTestId("item-status")).toHaveText(STEWARD_STATUS);

  // The star on A, and each option's consequence whole in the Options block, as hera served the item.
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
    await expect(listedOption(page, key).locator(".item-option-label")).toHaveText(label);
    await expect(listedOption(page, key).locator(".item-option-detail")).toHaveText(String(means));
    await expect(option(page, key)).toHaveAttribute("data-recommended", key === "A" ? "true" : "false");
  }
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
    await expect(listedOption(page, key).locator(".item-option-label")).toHaveText(label);
    await expect(listedOption(page, key).locator(".item-option-detail")).toHaveText(means);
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
