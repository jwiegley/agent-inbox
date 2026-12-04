// Offline and the outbox (the design, 7.5; S9.5), against the fixture fleet,
// in both engines: a routine answer given while hera cannot be reached waits
// on the device and goes, once, when hera answers again; a risky or a
// protected one is refused at the tap and nothing of it is kept; an answer
// whose 202 was lost on its way back goes again under the same id and is
// replayed by hera, never applied twice; a waiting answer outlives a reload
// of the page; one given more than ten minutes ago goes only on John's Send
// under `Not sent (1) \u00B7 Review`, and not at all once he discards it; an
// Undo inside the two seconds of its strip takes a waiting answer out again;
// and under that review nothing takes a press it was not aimed at (cases 40
// and 41 of the reviews' list; web/README.md, "The cases the reviews' fixes
// owe, by number"): of a double tap on Discard or on Send the second tap,
// which finds the neighbour's button where the first one landed, starts
// nothing, and a Send whose answer comes after the review was closed closes
// nothing that was opened since.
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
import { declare, MENU_OPEN, openForm, paneHolds, paneText, scan, STRICT_TAKEN, times, typedIn, typedOnce } from "./support/fleet";
import { uniqueName } from "./support/gateway";
import {
  answeredLongAgo, answersOf, answerWaits, arrived, backToTheStream, goOffline, goOnline, letPass, LIST_SETTLE_MS, loseAnswerOnce, member, middleOf, open, openItem, openStream, option, outbox,
  question, queuedMark, RECORDED_WAIT_MS, ROW_WAIT_MS, rowOf, SETTLE_MS, stopClock, takeCutLines, takeSelectReports, watch, WRITE_WAIT_MS,
} from "./support/page";
import { holdBack } from "./support/parity";

// The lines of C11.7 and C11.1 that the offline paths show.
const OFFLINE_SENDS = "Offline: sends within 10 min of reconnecting";
const OFFLINE_RISKY = "Offline: answer it when hera is reachable.";
const QUEUED = "Queued: sends when hera answers";
// The strip while an answer of the outbox is on its way (C11.2), and hera's receipt once it is applied.
const SENDING_FROM_THE_OUTBOX = /^Sending 1, given \d\d:\d\d offline$/;
const RECORDED = "\u2713 Recorded";
// An answer's line under the review of those not sent (C11.7).
const NOT_SENT_ANSWER = /^Answer 1, given \d\d:\d\d offline$/;

// What dev-menu's pane says once its menu has taken option 2.
const PERMISSIVE_TAKEN = "Using Permissive for the evaluation.";
// What dev-permission's pane shows while its dialog is open.
const DIALOG_OPEN = "Do you want to proceed?";
// The protected poll that a test declares for dev-prose, and the label of its option B, which the session is typed.
const PROTECTED_ASK = "Start the fixture deploy now?";
const LEAVE = "Leave it";

// How long a page that is live again is watched for an answer that must not go: the design's case, and every other.
const NO_SEND_MS = 10_000;
const QUIET_MS = 5_000;
// How long hera's second request for a lost answer may take: the page sends it at the next change of its stream.
const REPLAY_WAIT_MS = 30_000;
// How far the page's clock and the test's may read apart: both are the machine's.
const CLOCK_SLACK_MS = 2_000;
// The test of the refusals waits for two questions, one of them declared, and
// leaves that one answered; the test of the old answers pairs a profile of
// its own and asks dev-menu twice; and the test of the double taps pairs one
// too, and has three answers given long ago, each with the page cut off and
// let back.
const TWO_QUESTIONS_MS = 180_000;
const LONG_TEST_MS = 300_000;
const DOUBLE_TAPS_MS = 420_000;

// The routine poll that the test of the double taps declares for dev-prose, beside dev-menu's question, and what
// dev-prose's pane shows once it has taken its option A.
const ROUTINE_ASK = "Keep the fixture answers that wait?";
const KEEP_OR_NOT: readonly string[] = ["--option", "A|Keep", "--option", "B|Let go"];
const KEPT = "> Keep";
// The least width at which a sheet is a dialog near the window's top (base.css: from 700), in CSS pixels.
const DIALOG_FROM_PX = 700;
// How long a test looks for what a press that must start nothing would have started.
const NOTHING_STARTED_MS = 1_500;
// A button of the review as it is drawn while the sheet waits.
const WAITING = { disabled: true, busy: "true" };

// The path of the answer call of the item `id`.
function answerPath(id: string): string {
  return "/v1/items/" + id + "/answer";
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
  // Back on the stream the question has no row: John has answered it (J100), and its answer waits. The pass went on at
  // his tap (J104): to the item that follows the question in the list, the fleet's chat as a rule, whose page is left
  // by its Back; or, where the question was the list's only row, the page having opened before hera had served the
  // fleet's other rows, to nothing: the pane is empty, and is cleared to the list as after any last answer (J126).
  // Which of the two is the fleet's timing, and no matter here.
  await expect(page.locator('[data-testid="item"][data-item="' + id + '"]'), "the page of the question he answered").toHaveCount(0);
  if (await page.getByTestId("item-back").or(page.getByTestId("chat-back")).count() > 0) await backToTheStream(page);
  await expect(page.getByTestId("stream")).toBeVisible();
  await answerWaits(page, id);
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
  const typed = typedIn("dev-prose");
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
  expect(typedIn("dev-prose"), "nothing was typed for the poll").toEqual(typed);
  expect(await outbox(page)).toEqual([]);

  // The poll takes its answer while hera is reachable, by a tap, and the test leaves it answered.
  await open(page, poll);
  await option(page, "B").click();
  await expect.poll(() => seen.responses("POST", answerPath(asked)).map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  expect(seen.bodies("POST", "/answer")).toEqual([expect.objectContaining({ choice: "B", outbox: false, path: "screen" })]);
  await typedOnce("dev-prose", typed, "> " + LEAVE);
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
  await answerWaits(page, id);

  // The page is loaded again, still offline: its files load, since only the calls to hera are cut.
  await paced(page);
  await page.reload();
  // The list is drawn from the database, and draws no row of the question whose answer waits.
  await expect(page.getByTestId("stream")).toBeVisible({ timeout: LIVE_WAIT_MS });
  await expect(page.getByTestId("stream")).not.toHaveAttribute("data-gathering", "true", { timeout: LIVE_WAIT_MS });
  await answerWaits(page, id);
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
  const old = await answeredLongAgo(page, "1");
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
  // It arrives while the list is on screen, and where the list stands away from its top it waits behind the pill.
  await arrived(page, next);
  const second = await open(page, next);
  const discarded = await answeredLongAgo(page, "1");
  await backToTheStream(page);
  await goOnline(page);
  await expect(review).toHaveText("Not sent (1) \u00B7 Review");
  await answerWaits(page, second);
  await review.click();
  await expect(entries).toHaveCount(1);
  await expect(entries.locator(".row-line")).toHaveText(NOT_SENT_ANSWER);
  await entries.getByTestId("review-discard").click();
  await expect(sheet).toHaveCount(0);
  await expect(review).toHaveCount(0);
  await expect.poll(() => outbox(page), "the outbox once the answer is discarded").toEqual([]);
  // It never goes, and the question is John's to answer again: its row is back, and offers its answers.
  await expect(next).toBeVisible();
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

// What stands at `point` of the window: the button there, by its test id, with the answer of the review's entry
// that it is a button of, whether it is disabled and what `aria-busy` says; null where no button stands.
function buttonUnder(page: Page, point: { x: number; y: number }): Promise<{ act: string | null; answer: string | null; disabled: boolean; busy: string | null } | null> {
  return page.evaluate((at) => {
    const button = document.elementFromPoint(at.x, at.y)?.closest("button") ?? null;
    if (button === null) return null;
    return {
      act: button.getAttribute("data-testid"), answer: button.closest('[data-testid="review-entry"]')?.getAttribute("data-answer") ?? null,
      disabled: button.disabled, busy: button.getAttribute("aria-busy"),
    };
  }, point);
}

// Case 40 of the reviews' list (the screens' review, U15; `#during` of src/core/stream/review.ts): an entry of the
// review shows no more than its asker's title and `Answer {key}, given {HH:MM} offline`, and a Discard needs no
// network, so the list is drawn again at once after a tap and a neighbour's button stands where the tapped one
// stood. Two answers wait, each given more than ten minutes ago and offline: dev-menu's, and one to a routine poll
// that the test declares for dev-prose. The double tap is two taps at one point of the window, the second made
// once the list has been drawn anew, under the page's stopped clock, so that it falls inside the sheet's wait
// however long the machine takes: on the entry whose place the other one takes, the last of the list on a phone,
// where the sheet stands at the window's foot (the project's 390), and the first from 700 wide, where it is a
// dialog near the window's top (the desktop projects, their window set 700 wide). The second tap finds the
// neighbour's own Discard, or Send, at that point, drawn waiting, and starts nothing: after the double tap on
// Discard one answer waits and nothing was sent, and after the one on Send one answer waits and hera was sent one
// POST. The answer that the first double tap discarded is given again, long ago, before the second. The poll's
// answer is the one that is sent, and its session takes it once; dev-menu's is discarded at the end, by one tap,
// and its question stands in its pane as it stood.
test("aDoubleTapOnDiscardAndOnSendTakesOneEach", async ({ fresh, guard }, info) => {
  test.setTimeout(DOUBLE_TAPS_MS);
  const finger = info.project.name.endsWith("-phone");
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  const { page } = await pairIn(fresh, uniqueName("twice"));
  const seen = watch(fresh);
  const size = page.viewportSize();
  if (size === null) throw new Error("the page has no viewport");
  if (!finger) await page.setViewportSize({ width: DIALOG_FROM_PX, height: size.height });
  const review = page.getByTestId("review-row"), sheet = page.getByTestId("review-sheet"), entries = sheet.getByTestId("review-entry");
  const entryOf = (answer: string): Locator => sheet.locator('[data-testid="review-entry"][data-answer="' + answer + '"]');
  const press = (point: { x: number; y: number }): Promise<void> => (finger ? page.touchscreen.tap(point.x, point.y) : page.mouse.click(point.x, point.y));

  openForm("dev-menu");
  const typed = typedIn("dev-prose");
  const asked = "ask:" + declare("dev-prose", ["--ask", ROUTINE_ASK, ...KEEP_OR_NOT, "--blocking"]);
  scan();
  await openStream(page);
  const menu = question(page, "dev-menu"), poll = rowOf(page, asked);
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(poll).toBeVisible({ timeout: ROW_WAIT_MS });
  const menuId = (await menu.getAttribute("data-item")) ?? "";

  // The question of `row` answered `key` long ago and offline, and hera in reach again: the id its answer waits under.
  const givenLongAgo = async (row: Locator, key: string): Promise<string> => {
    await open(page, row);
    const entry = await answeredLongAgo(page, key);
    await backToTheStream(page);
    await goOnline(page);
    return String(member(entry, "id"));
  };
  // The review opened on two answers, and a double tap on `act` of the one whose place the other takes: the first
  // tap is awaited until the list is drawn with one entry, within `within`; the second follows at the same point,
  // under the stopped clock. The answer aimed at, and the other, which is the one that waits afterwards.
  const twice = async (act: "review-send" | "review-discard", within: number): Promise<{ aimed: string; other: string }> => {
    await expect(review).toHaveText("Not sent (2) \u00B7 Review");
    await review.click();
    await expect(entries).toHaveCount(2);
    const listed = await entries.evaluateAll((all) => all.map((one) => one.getAttribute("data-answer") ?? ""));
    const [aimed = "", other = ""] = finger ? [...listed].reverse() : listed;
    const button = entryOf(aimed).getByTestId(act);
    await expect(button, "the sheet waits no more after its opening").toBeEnabled();
    const point = await middleOf(button);

    // The page's clock stands from here on: what follows the first tap is inside the sheet's wait for as long as the test says.
    await stopClock(page);
    await press(point);
    await expect(entries, "the first tap took its answer out of the list").toHaveCount(1, { timeout: within });
    expect(await buttonUnder(page, point), "the neighbour's own button stands where the first tap landed, drawn waiting").toEqual({ act, answer: other, ...WAITING });
    await press(point);
    await page.waitForTimeout(NOTHING_STARTED_MS);
    expect(await buttonUnder(page, point), "the sheet still waits: the page's clock stands").toEqual({ act, answer: other, ...WAITING });
    expect((await outbox(page)).map((kept) => member(kept, "id")), "the one answer that waits after the double tap").toEqual([other]);
    // Once the wait has had its time the neighbour's button takes a press again, and the second tap is not made up for.
    await letPass(page, SETTLE_MS);
    await expect(entryOf(other).getByTestId(act)).toBeEnabled();
    await page.clock.resume();
    await expect(entries).toHaveCount(1);
    return { aimed, other };
  };

  // dev-menu's answer first, then the poll's: the review lists the newest first since J94, the poll's and then dev-menu's.
  const menus = await givenLongAgo(menu, "1");
  const polls = await givenLongAgo(poll, "A");

  // A double tap on Discard: one answer remains, and nothing was sent.
  const discarded = await twice("review-discard", WRITE_WAIT_MS);
  expect([discarded.aimed, discarded.other], "the answer aimed at, and its neighbour").toEqual(finger ? [menus, polls] : [polls, menus]);
  expect(seen.bodies("POST", "/answer"), "a Discard sends nothing").toEqual([]);
  await sheet.getByTestId("review-done").click();
  await expect(sheet).toHaveCount(0);
  await expect(review).toHaveText("Not sent (1) \u00B7 Review");

  // The discarded answer's question offers its answers again, and is answered again, long ago: two answers wait once more.
  const again = finger ? await givenLongAgo(menu, "1") : await givenLongAgo(poll, "A");

  // A double tap on Send: one POST, the poll's answer, which hera takes; and one answer remains, dev-menu's.
  const sent = await twice("review-send", WRITE_WAIT_MS);
  expect([sent.aimed, sent.other], "the answer aimed at, and its neighbour").toEqual(finger ? [polls, again] : [again, menus]);
  await expect.poll(() => seen.responses("POST", answerPath(asked)).map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  expect(seen.bodies("POST", "/answer"), "hera was sent one POST: the second tap sent nothing").toEqual([
    expect.objectContaining({ answer_id: sent.aimed, choice: "A", outbox: true }),
  ]);
  await typedOnce("dev-prose", typed, KEPT);

  // The answer that still waits, dev-menu's, is discarded by one tap, and was never sent: its question stands in its pane as it stood.
  await entryOf(sent.other).getByTestId("review-discard").click();
  await expect(sheet).toHaveCount(0);
  await expect(review).toHaveCount(0);
  await expect.poll(() => outbox(page), "the outbox once the last answer is discarded").toEqual([]);
  await page.waitForTimeout(QUIET_MS);
  expect(seen.bodies("POST", "/answer"), "one POST over the whole test").toHaveLength(1);
  expect(seen.bodies("POST", answerPath(menuId)), "dev-menu's answer was never sent").toEqual([]);
  expect(paneText("dev-menu")).toContain(MENU_OPEN);
  takeCutLines(guard);
});

// Case 41 of the reviews' list (`gone` of src/core/stream/review.ts): the review reads the outbox once its Send is
// over, and closes itself where nothing is left in it; its close is the screen's own, which would close whatever
// was opened since. dev-menu's answer, given more than ten minutes ago and offline, is sent under the review with
// its POST held back on its way to hera; the review is closed by its Done while the Send is out, and the list's
// filter opened, a sheet on a phone and the list's own panel from 700; then the POST is let go. hera takes the
// answer, the outbox is empty, the row of the review is gone, and the filter stands open still: the reading that
// came after the review had gone closed nothing.
test("aLateReadingClosesNothing", async ({ fresh, guard, browserName }) => {
  test.setTimeout(LONG_TEST_MS);
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  const { page } = await pairIn(fresh, uniqueName("late"));
  const seen = watch(fresh);
  const review = page.getByTestId("review-row"), sheet = page.getByTestId("review-sheet"), entries = sheet.getByTestId("review-entry");
  const filter = page.getByTestId("filter-sheet");

  openForm("dev-menu");
  await openStream(page);
  const id = await openItem(page, "dev-menu");
  const old = await answeredLongAgo(page, "1");
  await backToTheStream(page);
  await goOnline(page);
  await expect(review).toHaveText("Not sent (1) \u00B7 Review");
  await review.click();
  await expect(entries).toHaveCount(1);

  // Send, its POST held back: the review is closed while it is out, and the filter opened.
  const held = await holdBack(page, "POST", "/answer");
  try {
    await entries.getByTestId("review-send").click();
    await held.asked;
    await sheet.getByTestId("review-done").click();
    await expect(sheet).toHaveCount(0);
    await page.getByTestId("filter-open").click();
    await expect(filter).toBeVisible();
    expect(seen.responses("POST", answerPath(id)), "the Send has no answer while it is held back").toEqual([]);
  } finally {
    await held.release();
  }

  // hera takes the answer, and the Send's own reading finds nothing left under the review.
  await expect.poll(() => seen.responses("POST", answerPath(id)).map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  expect(seen.bodies("POST", "/answer")).toEqual([
    expect.objectContaining({ answer_id: member(old, "id"), choice: "1", given_at: member(old, "given_at"), outbox: true }),
  ]);
  await expect.poll(() => outbox(page), "the outbox once hera has taken the answer").toEqual([]);
  await expect(review).toHaveCount(0);
  await page.waitForTimeout(NOTHING_STARTED_MS);
  await expect(filter, "the filter stands open: the reading that came after the review had gone closed nothing").toBeVisible();
  await page.getByTestId("filter-done").click();
  await expect(filter).toHaveCount(0);
  await paneHolds("dev-menu", STRICT_TAKEN);
  expect(seen.bodies("POST", "/answer")).toHaveLength(1);
  takeCutLines(guard);
  await takeSelectReports(guard, browserName, 1);
});

// The review that closes itself by hera's word (the lead's ruling of 2026-12-03, for a list that comes under his
// finger by no press of his at that moment). The Send of the last answer under the review waits for hera, the whole
// sheet waiting with it, and once she has answered the sheet closes itself: the list stands where the sheet's Send
// was pressed, some time after his press. The list's settle time alone held its rows then, 300 ms for a tap. It
// holds every row now for the rest time, 600 ms from the close (REST_MS of src/core/stream/stillness.ts,
// `cameUnasked`), as it holds a list that an item's page gives way to by itself: a tap, or a click, at a row's
// answer inside that time finds it drawn waiting and sends nothing, and one after it answers the row. Here the
// Send's POST is held back on its way to hera for a second and a half, so that the close is hers and not his press's.
test("theListAReviewUncoversByHerasWordTakesNoPressForTheRestTime", async ({ fresh, guard }, info) => {
  test.setTimeout(LONG_TEST_MS);
  const REST_MS = 600;
  const finger = info.project.name.endsWith("-phone");
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  const { page } = await pairIn(fresh, uniqueName("uncovers"));
  const seen = watch(fresh);
  const review = page.getByTestId("review-row"), sheet = page.getByTestId("review-sheet"), entries = sheet.getByTestId("review-entry");
  const press = (x: number, y: number): Promise<void> => (finger ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));

  openForm("dev-menu");
  // A routine poll of another session's, which stands in the list when the review closes.
  const asked = "ask:" + declare("dev-prose", ["--ask", "Is this the row under his finger when the review closes?", ...KEEP_OR_NOT, "--blocking"]);
  scan();
  await openStream(page);
  const menu = question(page, "dev-menu");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(rowOf(page, asked)).toBeVisible({ timeout: ROW_WAIT_MS });
  await open(page, menu);
  const old = await answeredLongAgo(page, "1");
  await backToTheStream(page);
  await goOnline(page);
  await expect(review).toHaveText("Not sent (1) \u00B7 Review");
  await review.click();
  await expect(entries).toHaveCount(1);
  const send = entries.getByTestId("review-send");
  await expect(send, "the sheet waits no more after its opening").toBeEnabled();
  // In the page: each press as it comes down, with its time and the row and control under it.
  await page.evaluate(() => {
    const kept: [number, string][] = [];
    Reflect.set(window, "__uncovered", kept);
    window.addEventListener("pointerdown", (event) => {
      const control = document.elementFromPoint(event.clientX, event.clientY)?.closest("button") ?? null, row = control?.closest('[data-testid="row"]') ?? null;
      kept.push([performance.now(), (row?.getAttribute("data-item") ?? "no row") + " " + (control?.getAttribute("data-action") ?? control?.getAttribute("data-testid") ?? "no control") + (control !== null && control.disabled ? " disabled" : "")]);
    }, { capture: true });
  });

  // Send, its POST held back: the sheet stands, waiting, for as long.
  const held = await holdBack(page, "POST", "/answer");
  let closed: Promise<{ at: number; x: number; y: number } | null>;
  try {
    await send.click();
    await held.asked;
    await page.waitForTimeout(1_500);
    await expect(sheet, "the sheet stands while its Send is out").toBeVisible();
    // The first frame without the sheet: when, and where the poll's first answer stands.
    closed = page.evaluate((id) => new Promise<{ at: number; x: number; y: number } | null>((done) => {
      const began = performance.now();
      const read = (): void => {
        const box = document.querySelector('[data-testid="row"][data-item="' + id + '"] [data-action="answer:A"]')?.getBoundingClientRect() ?? null;
        if (document.querySelector('[data-testid="review-sheet"]') === null && box !== null && box.width > 0) done({ at: performance.now(), x: box.left + box.width / 2, y: box.top + box.height / 2 });
        else if (performance.now() - began > 30_000) done(null);
        else requestAnimationFrame(read);
      };
      requestAnimationFrame(read);
    }), asked);
  } finally {
    await held.release();
  }
  const came = await closed;
  if (came === null) throw new Error("the review stood 30 s after its Send was let go");
  // A press at the poll's first answer inside the rest time, and one after it.
  await page.waitForTimeout(REST_MS - 190);
  await press(came.x, came.y);
  await page.waitForTimeout(250);
  await press(came.x, came.y);
  await expect.poll(() => seen.responses("POST", answerPath(asked)).map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  const taps = (await page.evaluate(() => Reflect.get(window, "__uncovered") as [number, string][])).slice(-2).map(([at, what]) => [Math.round(at - came.at), what] as const);
  const early = taps[0] ?? [0, ""], late = taps[1] ?? [0, ""];
  test.skip(early[0] >= REST_MS - 40, "the first press came " + String(early[0]) + " ms after the review closed: this machine cannot press inside the rest time now");
  // Past the list's settle time and inside the rest time: the press finds the answer waiting.
  expect(early[0], "the first press's time after the review closed").toBeGreaterThanOrEqual(LIST_SETTLE_MS);
  expect(early[1], "what a press " + String(early[0]) + " ms after the review closed landed on").toBe(asked + " answer:A disabled");
  expect(late[0], "the second press's time after the review closed").toBeGreaterThanOrEqual(REST_MS);
  expect(late[1], "what a press " + String(late[0]) + " ms after the review closed landed on").toBe(asked + " answer:A");
  // hera was sent two answers over the whole test: the one under the review, and the poll's, once.
  expect(seen.bodies("POST", "/answer")).toEqual([
    expect.objectContaining({ answer_id: member(old, "id"), choice: "1", outbox: true }),
    expect.objectContaining({ choice: "A" }),
  ]);
  await expect(review).toHaveCount(0);
  takeCutLines(guard);
});
