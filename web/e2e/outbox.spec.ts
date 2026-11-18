// Offline and the outbox (the design, 7.5; S9.5), against the fixture fleet,
// in both engines: a routine answer given while hera cannot be reached waits
// on the device and goes, once, when hera answers again; a risky or a
// protected one is refused at the tap and nothing of it is kept; an answer
// whose 202 was lost on its way back goes again under the same id and is
// replayed by hera, never applied twice; a waiting answer outlives a reload
// of the page; one given more than ten minutes ago goes only on John's Send
// under `Not sent (1) \u00B7 Review`, and not at all once he discards it; and
// an Undo inside the two seconds of its strip takes a waiting answer out
// again.
//
// hera is the judge of every send: the 202 says that the body the page kept
// was one it takes, and `replayed` that a second send under an answer's id
// was read as the first. What the page keeps is read from its own database
// (`dump`), and what reached a session from its pane.
//
// Several lines of the strip stand for two seconds, or only for as long as a
// call is on its way, so each test that reads one records every line the
// strip shows (`recordStrip`) and reads the record.
//
// The run has one fleet and one gateway, which the four projects use one
// after another: each test asks for its question first, and ends with what it
// asked either answered and applied or, where the test's point is that
// nothing was sent, standing open in its pane as it stood.
import type { Locator, Page } from "@playwright/test";
import { expect, LIVE_WAIT_MS, paced, pairIn, test } from "./fixtures";
import { readEnv } from "./support/env";
import { declare, MENU_OPEN, openForm, paneText, scan } from "./support/fleet";
import { uniqueName } from "./support/gateway";
import {
  dump, goOffline, goOnline, loseAnswerOnce, member, open, openItem, openStream, question, RECORDED_WAIT_MS, ROW_WAIT_MS, takeCutLines,
  watch, WRITE_WAIT_MS,
} from "./support/page";

// The lines of C11.7 and C11.1 that the offline paths show.
const OFFLINE_SENDS = "Offline: sends within 10 min of reconnecting";
const OFFLINE_RISKY = "Offline: answer it when hera is reachable.";
const QUEUED = "Queued: sends when hera answers";
// The strip while an answer of the outbox is on its way (C11.2), and hera's receipt once it is applied.
const SENDING_FROM_THE_OUTBOX = /^Sending 1, given \d\d:\d\d offline$/;
const RECORDED = "\u2713 Recorded";
// An answer's line under the review of those not sent (C11.7).
const NOT_SENT_ANSWER = /^Answer 1, given \d\d:\d\d offline$/;

// What dev-menu's pane says once its menu has taken option 1, and option 2.
const STRICT_TAKEN = "Using Strict (Recommended) for the evaluation.";
const PERMISSIVE_TAKEN = "Using Permissive for the evaluation.";
// What dev-permission's pane shows while its dialog is open.
const DIALOG_OPEN = "Do you want to proceed?";
// The protected poll that a test declares for dev-prose, and the label of its option B, which the session is typed.
const PROTECTED_ASK = "Start the fixture deploy now?";
const LEAVE = "Leave it";

// How far a test's clock is set back before a tap: more than the 600 s within which an answer goes by itself (7.5).
const SET_BACK_MS = 700_000;
const WINDOW_MS = 600_000;
// How long a page that is live again is watched for an answer that must not go: the design's case, and every other.
const NO_SEND_MS = 10_000;
const QUIET_MS = 5_000;
// How long hera's second request for a lost answer may take: the page sends it at the next change of its stream.
const REPLAY_WAIT_MS = 30_000;
// How far the page's clock and the test's may read apart: both are the machine's.
const CLOCK_SLACK_MS = 2_000;
// The test of the refusals waits for two questions, one of them declared, and
// leaves that one answered; the test of the old answers pairs a profile of
// its own and asks dev-menu twice.
const TWO_QUESTIONS_MS = 180_000;
const LONG_TEST_MS = 300_000;

// How often `text` stands in `whole`.
function times(whole: string, text: string): number {
  return whole.split(text).length - 1;
}

// A pane's text, awaited until it holds `text`.
async function paneHolds(title: string, text: string): Promise<void> {
  await expect.poll(() => paneText(title), { message: "the pane of " + title + " holds: " + text, timeout: RECORDED_WAIT_MS }).toContain(text);
}

// The option of the key `key` on the item's screen.
function option(page: Page, key: string): Locator {
  return page.getByTestId("option").and(page.locator('[data-key="' + key + '"]'));
}

// The mark `queued` of a row, and the answers that the row itself offers.
function queuedMark(row: Locator): Locator {
  return row.getByTestId("row-mark").filter({ hasText: /^queued$/ });
}
function answersOf(row: Locator): Locator {
  return row.locator('[data-testid="row-action"][data-action^="answer:"]');
}

// The path of the answer call of the item `id`.
function answerPath(id: string): string {
  return "/v1/items/" + id + "/answer";
}

// The records of the store `outbox` of the page's database, each as the page kept it.
async function outbox(page: Page): Promise<unknown[]> {
  const kept: unknown = JSON.parse(await dump(page));
  const records = member(member(kept, "stores"), "outbox");
  if (!Array.isArray(records)) throw new Error("the dump names no store outbox");
  return records.map((record: unknown) => member(record, "value"));
}

// The one answer that waits in the page's outbox, once it is kept there.
async function waiting(page: Page): Promise<unknown> {
  await expect.poll(() => outbox(page), "the outbox keeps the answer").toHaveLength(1);
  return (await outbox(page))[0];
}

// A wire time as milliseconds; NaN for what is none.
function millis(time: unknown): number {
  return typeof time === "string" ? Date.parse(time) : Number.NaN;
}

// In the page: every line the strip shows from now on, in order, with an
// empty text while it shows none. The function given back reads them. The
// record lives as long as the page's document: a reload ends it.
async function recordStrip(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const seen: string[] = [];
    Reflect.set(window, "e2eStripLines", seen);
    const note = (): void => {
      const line = document.querySelector('[data-testid="strip-line"]')?.textContent ?? "";
      if (seen.at(-1) !== line) seen.push(line);
    };
    new MutationObserver(note).observe(document.body, { subtree: true, childList: true, characterData: true });
    note();
  });
  return () => page.evaluate(() => {
    const seen: unknown = Reflect.get(window, "e2eStripLines");
    return Array.isArray(seen) ? seen.map(String) : [];
  });
}

// From an item's screen, or from the screen a later plan fills, where the
// pass came to a chat, back to the stream: the screen's own way back.
async function backToTheStream(page: Page): Promise<void> {
  await page.getByTestId("item-back").or(page.getByTestId("later-back")).click();
  await expect(page.getByTestId("item").or(page.getByTestId("later"))).toHaveCount(0);
  await expect(page.getByTestId("stream")).toBeVisible();
}

// The item on screen, offline, is risky or protected: the bar says that it
// is answered when hera is reachable, a tap on the option `key` is refused
// with that line, the pass comes back to the item, and the outbox keeps
// nothing. The strip is awaited empty first, so that the line read after the
// tap is this tap's.
async function refusedAtTheTap(page: Page, strip: () => Promise<string[]>, id: string, key: string): Promise<void> {
  const item = page.getByTestId("item");
  await expect(page.getByTestId("bar-offline")).toHaveText(OFFLINE_RISKY);
  await expect(page.getByTestId("strip-line")).toHaveCount(0);
  const before = (await strip()).length;
  await option(page, key).click();
  await expect.poll(async () => (await strip()).slice(before), "the strip after the tap on " + key).toContain(OFFLINE_RISKY);
  await expect(item).toHaveAttribute("data-item", id);
  await expect(item).toHaveAttribute("data-bar", "options");
  expect(await outbox(page), "the outbox after a refused tap").toEqual([]);
}

// On the item's screen, hera in reach: the page goes offline, its clock is
// set back by more than ten minutes, option 1 is tapped and kept, and the
// clock is set to now again, so that the answer was given more than ten
// minutes ago by the time the page signs anything. The answer as the outbox
// keeps it.
async function answerLongAgo(page: Page): Promise<unknown> {
  await goOffline(page);
  const back = Date.now() - SET_BACK_MS;
  await page.clock.setSystemTime(back);
  await option(page, "1").click();
  const entry = await waiting(page);
  await page.clock.setSystemTime(Date.now());
  const given = millis(member(entry, "given_at"));
  expect(given, "the tap's time, by the clock that was set back").toBeGreaterThanOrEqual(back - CLOCK_SLACK_MS);
  expect(given, "the tap's time is more than ten minutes ago").toBeLessThan(Date.now() - WINDOW_MS);
  return entry;
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("aRoutineAnswerGivenOfflineGoesWhenHeraAnswers", async ({ page, profile, guard }) => {
  openForm("dev-menu");
  const seen = watch(profile.context);
  await openStream(page);
  const menu = question(page, "dev-menu");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(answersOf(menu), "the row of a routine question offers its answers").not.toHaveCount(0);
  const id = await open(page, menu);
  const strip = await recordStrip(page);
  await goOffline(page);
  await expect(page.getByTestId("bar-offline")).toHaveText(OFFLINE_SENDS);

  // The tap is kept, with its time, and nothing is sent.
  const from = Date.now();
  await option(page, "1").click();
  await expect.poll(strip, "the strip after the tap").toContain(QUEUED);
  const entry = await waiting(page);
  const until = Date.now();
  expect(entry).toMatchObject({ kind: "answer", target: id, key: "1", path: "screen" });
  const given = millis(member(entry, "given_at"));
  expect(given, "the tap's time").toBeGreaterThanOrEqual(from - CLOCK_SLACK_MS);
  expect(given, "the tap's time").toBeLessThanOrEqual(until + CLOCK_SLACK_MS);
  // Back on the stream the row says that its answer waits, and offers none.
  await backToTheStream(page);
  await expect(queuedMark(menu)).toHaveCount(1);
  await expect(answersOf(menu)).toHaveCount(0);
  expect(seen.bodies("POST", "/answer"), "nothing is sent while hera cannot be reached").toEqual([]);

  // hera answers again: the answer goes, once, as the outbox kept it.
  await goOnline(page);
  await expect.poll(() => seen.responses("POST", answerPath(id)).map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  expect(seen.bodies("POST", "/answer")).toEqual([
    expect.objectContaining({ answer_id: member(entry, "id"), choice: "1", given_at: member(entry, "given_at"), outbox: true }),
  ]);
  // The strip said that it was on its way, as given offline, and then reads hera's receipt.
  await expect.poll(strip, { message: "the strip once the answer is applied", timeout: RECORDED_WAIT_MS }).toContain(RECORDED);
  const lines = await strip(), sending = lines.findIndex((line) => SENDING_FROM_THE_OUTBOX.test(line));
  expect(sending, "the strip while the answer was on its way: " + lines.join(" | ")).toBeGreaterThan(lines.indexOf(QUEUED));
  expect(lines.lastIndexOf(RECORDED)).toBeGreaterThan(sending);
  await paneHolds("dev-menu", STRICT_TAKEN);
  await expect.poll(() => outbox(page), "the outbox once the answer has gone").toEqual([]);
  expect(seen.bodies("POST", "/answer")).toHaveLength(1);
  takeCutLines(guard);
});

test("aRiskyAnswerOfflineIsRefusedAtTheTap", async ({ page, profile, guard }, info) => {
  test.setTimeout(TWO_QUESTIONS_MS);
  openForm("dev-permission");
  const typed = times(paneText("dev-prose"), "> " + LEAVE);
  const declared = declare("dev-prose", ["--ask", PROTECTED_ASK, "--option", "A|Start now", "--option", "B|" + LEAVE, "--protected", "--blocking"]);
  scan();
  const seen = watch(profile.context);
  await openStream(page);
  const permission = question(page, "dev-permission");
  // The item of a declared question carries its declaration's id.
  const poll = page.locator('[data-testid="row"][data-item="ask:' + declared + '"]');
  await expect(poll).toBeVisible({ timeout: ROW_WAIT_MS });
  const strip = await recordStrip(page);

  // The permission dialog, which is risky.
  const dialog = await open(page, permission);
  await goOffline(page);
  await refusedAtTheTap(page, strip, dialog, "1");
  // The same on a protected poll that a session declared.
  if (info.project.name.endsWith("-phone")) await backToTheStream(page);
  const asked = await open(page, poll);
  await expect(page.getByTestId("panel-question")).toHaveText(PROTECTED_ASK);
  await refusedAtTheTap(page, strip, asked, "A");
  if (info.project.name.endsWith("-phone")) await backToTheStream(page);
  await expect(queuedMark(permission)).toHaveCount(0);
  await expect(queuedMark(poll)).toHaveCount(0);
  await expect(page.getByTestId("review-row")).toHaveCount(0);

  // hera answers again, and nothing goes: the dialog stands open in its pane, and the poll in the stream.
  await goOnline(page);
  await page.waitForTimeout(QUIET_MS);
  expect(seen.bodies("POST", "/answer"), "no answer is sent once hera is reachable").toEqual([]);
  expect(paneText("dev-permission")).toContain(DIALOG_OPEN);
  expect(times(paneText("dev-prose"), "> " + LEAVE), "nothing was typed for the poll").toBe(typed);
  expect(await outbox(page)).toEqual([]);

  // The poll takes its answer while hera is reachable, by a tap, and the test leaves it answered.
  await open(page, poll);
  await option(page, "B").click();
  await expect.poll(() => seen.responses("POST", answerPath(asked)).map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  expect(seen.bodies("POST", "/answer")).toEqual([expect.objectContaining({ choice: "B", outbox: false, path: "screen" })]);
  await expect.poll(() => times(paneText("dev-prose"), "> " + LEAVE), { message: "dev-prose's pane holds the answer, typed once", timeout: RECORDED_WAIT_MS })
    .toBe(typed + 1);
  takeCutLines(guard);
});

test("aLostAcceptanceIsReplayedNotDoubled", async ({ page, profile, guard }) => {
  openForm("dev-menu");
  const seen = watch(profile.context);
  await openStream(page);
  const id = await openItem(page, "dev-menu");
  const strip = await recordStrip(page);

  // hera takes the answer, and the page never hears so: it keeps the answer to send again.
  const lost = loseAnswerOnce(page, "/answer");
  await option(page, "1").click();
  const first = (await lost).body;
  expect(first).toMatchObject({ choice: "1", outbox: false });
  await expect.poll(strip, "the strip once the answer was lost").toContain(QUEUED);

  // The second request is the first's answer again, and hera reads it so.
  await expect.poll(() => seen.bodies("POST", answerPath(id)).length, { message: "the answer goes again", timeout: REPLAY_WAIT_MS }).toBe(2);
  const [sent, again] = seen.bodies("POST", answerPath(id));
  expect(sent).toEqual(first);
  expect(member(first, "answer_id")).toEqual(expect.stringMatching(/^[0-9a-f-]{36}$/));
  expect(again).toMatchObject({ answer_id: member(first, "answer_id"), given_at: member(first, "given_at"), choice: "1", outbox: true });
  // The lost request has no answer here: the one answer is the second's.
  await expect.poll(() => seen.responses("POST", answerPath(id)), { timeout: WRITE_WAIT_MS })
    .toEqual([{ status: 202, json: expect.objectContaining({ replayed: true, answer_id: member(first, "answer_id") }) }]);

  // The pane took the answer once: its menu is answered, and nothing was typed after it.
  await paneHolds("dev-menu", STRICT_TAKEN);
  await expect.poll(() => outbox(page), "the outbox once hera has taken the answer").toEqual([]);
  await page.waitForTimeout(QUIET_MS);
  const pane = paneText("dev-menu");
  expect(times(pane, STRICT_TAKEN)).toBe(1);
  expect(pane, "nothing was typed into the session after its answer").not.toMatch(/^> /m);
  expect(seen.bodies("POST", "/answer")).toHaveLength(2);
  takeCutLines(guard);
});

test("aQueuedAnswerSurvivesAReloadAndGoesOnce", async ({ page, profile, guard }) => {
  openForm("dev-menu");
  const seen = watch(profile.context);
  await openStream(page);
  const menu = question(page, "dev-menu");
  const id = await open(page, menu);
  await goOffline(page);
  await option(page, "1").click();
  const entry = await waiting(page);
  await backToTheStream(page);
  await expect(queuedMark(menu)).toHaveCount(1);

  // The page is loaded again, still offline: its files load, since only the calls to hera are cut.
  await paced(page);
  await page.reload();
  await expect(menu).toBeVisible({ timeout: LIVE_WAIT_MS });
  await expect(menu).toHaveAttribute("data-item", id);
  await expect(queuedMark(menu)).toHaveCount(1);
  await expect(answersOf(menu)).toHaveCount(0);
  expect(await outbox(page)).toEqual([entry]);
  expect(seen.bodies("POST", "/answer")).toEqual([]);

  // hera answers again: the answer goes as it was kept before the reload, and once.
  await goOnline(page);
  await expect.poll(() => seen.responses("POST", answerPath(id)).map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  expect(seen.bodies("POST", "/answer")).toEqual([
    expect.objectContaining({ answer_id: member(entry, "id"), choice: "1", given_at: member(entry, "given_at"), outbox: true }),
  ]);
  await paneHolds("dev-menu", STRICT_TAKEN);
  await expect.poll(() => outbox(page), "the outbox once the answer has gone").toEqual([]);
  await page.waitForTimeout(QUIET_MS);
  expect(seen.bodies("POST", "/answer")).toHaveLength(1);
  takeCutLines(guard);
});

test("anAnswerOlderThanTenMinutesWaitsForJohn", async ({ fresh, guard }) => {
  test.setTimeout(LONG_TEST_MS);
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  const { page } = await pairIn(fresh, uniqueName("outbox"));
  const seen = watch(fresh);
  const review = page.getByTestId("review-row"), sheet = page.getByTestId("review-sheet"), entries = sheet.getByTestId("review-entry");

  openForm("dev-menu");
  await openStream(page);
  const first = await openItem(page, "dev-menu");
  const old = await answerLongAgo(page);
  await backToTheStream(page);

  // hera answers again, and the answer does not go by itself: it waits under the review.
  await goOnline(page);
  await page.waitForTimeout(NO_SEND_MS);
  expect(seen.bodies("POST", "/answer"), "an answer more than ten minutes old is not sent by itself").toEqual([]);
  await expect(review).toHaveText("Not sent (1) \u00B7 Review");
  await review.click();
  await expect(sheet).toBeVisible();
  await expect(entries).toHaveCount(1);
  await expect(entries.locator(".row-name")).toHaveText("dev-menu");
  await expect(entries.locator(".row-line")).toHaveText(NOT_SENT_ANSWER);
  // Send: it goes as it was kept, and hera takes it.
  await entries.getByTestId("review-send").click();
  await expect.poll(() => seen.responses("POST", answerPath(first)).map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  expect(seen.bodies("POST", "/answer")).toEqual([
    expect.objectContaining({ answer_id: member(old, "id"), choice: "1", given_at: member(old, "given_at"), outbox: true }),
  ]);
  await expect(sheet).toHaveCount(0);
  await expect(review).toHaveCount(0);
  await paneHolds("dev-menu", STRICT_TAKEN);

  // A second such answer, to the menu's next question, is discarded under the review.
  openForm("dev-menu");
  const next = page.locator('[data-testid="row"][data-kind="poll"]:not([data-item="' + first + '"])')
    .filter({ has: page.getByTestId("row-title").and(page.getByText("dev-menu", { exact: true })) }).last();
  const second = await open(page, next);
  const discarded = await answerLongAgo(page);
  await backToTheStream(page);
  await goOnline(page);
  await expect(review).toHaveText("Not sent (1) \u00B7 Review");
  await expect(queuedMark(next)).toHaveCount(1);
  await review.click();
  await expect(entries).toHaveCount(1);
  await expect(entries.locator(".row-line")).toHaveText(NOT_SENT_ANSWER);
  await entries.getByTestId("review-discard").click();
  await expect(sheet).toHaveCount(0);
  await expect(review).toHaveCount(0);
  await expect.poll(() => outbox(page), "the outbox once the answer is discarded").toEqual([]);
  // It never goes, and its row offers its answers again.
  await expect(queuedMark(next)).toHaveCount(0);
  await expect(answersOf(next)).not.toHaveCount(0);
  await page.waitForTimeout(QUIET_MS);
  expect(seen.bodies("POST", answerPath(second)), "a discarded answer is never sent").toEqual([]);

  // Its item takes an answer again, which goes at once and under an id of its own.
  await open(page, next);
  await option(page, "2").click();
  await expect.poll(() => seen.responses("POST", answerPath(second)).map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  const [taken] = seen.bodies("POST", answerPath(second));
  expect(taken).toMatchObject({ choice: "2", outbox: false });
  expect(member(taken, "answer_id")).not.toBe(member(discarded, "id"));
  await paneHolds("dev-menu", PERMISSIVE_TAKEN);
  expect(seen.bodies("POST", "/answer")).toHaveLength(2);
  takeCutLines(guard);
});

test("anUndoOfAQueuedAnswerTakesItOutOfTheOutbox", async ({ page, profile, guard }) => {
  openForm("dev-menu");
  const seen = watch(profile.context);
  await openStream(page);
  const menu = question(page, "dev-menu");
  await open(page, menu);
  const strip = await recordStrip(page);
  await goOffline(page);
  // The tap, and Undo at once: the strip offers it for two seconds.
  await option(page, "1").click();
  await page.getByTestId("strip-undo").click();
  expect(await strip(), "the strip said that the answer waited").toContain(QUEUED);
  await expect.poll(() => outbox(page), "the outbox after the Undo").toEqual([]);
  await backToTheStream(page);
  await expect(queuedMark(menu)).toHaveCount(0);
  await expect(answersOf(menu)).not.toHaveCount(0);

  // hera answers again, and nothing goes: the menu stands open in its pane.
  await goOnline(page);
  await page.waitForTimeout(QUIET_MS);
  expect(seen.bodies("POST", "/answer"), "an answer that was undone is never sent").toEqual([]);
  expect(await outbox(page)).toEqual([]);
  expect(paneText("dev-menu")).toContain(MENU_OPEN);
  takeCutLines(guard);
});
