// The flicker probe (John's word of 2026-12-02: "a lot of flickering as I
// use the AI and I click on buttons", in Firefox on a desktop). It asserts
// nothing of the page: it presses what he presses, on the fixture fleet,
// with a window of frames open around each press (support/frames.ts), and
// writes what an eye would call a flicker in each window, for a reader.
//
// It is no spec of the suite, and is run through its own configuration
// (flicker.config.ts, which says how). Where INBOX_FLICKER_OUT names a
// directory, each window is written there under its project: `<n>-<label>.json`,
// the flickers found, the window told frame by frame, and its frames; and
// `summary.txt`, a line for each flicker of each press. Without it they go
// under `test-results/flicker`, which the next run of Playwright empties.
//
// The presses, each a test of its own so that a run of one stays short: a
// row opened, an option answered, which shows the item that follows (J104),
// through its hold; an answer undone, which brings its item back; the down
// chevron; the same answer with the list held to its questions, so that the
// item that follows is a question and no chat, and the Undo that comes back
// from it; a Reply's sheet opened, typed in and sent, and a row
// marked read; the stream's filter and its Refresh, and the five entries of
// the frame; the page put away and shown again; a question that arrives
// while the list is shown, and one that
// is answered at its terminal while its screen is shown; and, with a long
// list and nothing pressed at all, what hera's own updates do: a stretch
// of nothing, a notice that comes and one that ends, a session that says
// more, and a question that arrives. And the screens beside the stream and
// the item, for the controls there that wait a settle time: a session's and
// the steward's detail opened from the Fleet, a chat opened and its session
// saying more; Health with two alarms standing, and one acknowledged; and
// the steward's letter sheet, opened, a letter chosen and sent, and undone
// inside its hold so that the steward's question stands for the next run.
//
// What a run may be told besides, each by a variable of the environment:
// INBOX_FLICKER_DELAY_MS adds so many ms to each of hera's answers to the
// paired page, so that a state which lasts for as long as hera takes to
// answer can be told from one that lasts a frame; INBOX_FLICKER_SHOTS=1
// takes pictures in the windows that name times for them; and
// INBOX_FLICKER_BARE=1 makes the presses and records nothing, which says
// whether a line in the guard is a press's own or the recorder's.
//
// The guard is on every test, as on every spec's. Each window says how many
// lines it gained, so that a press which made the page break its policy or
// write an error is named. WebKit's own report of each select it draws is
// taken where a test draws one, as the suite's specs take it.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page, TestInfo } from "@playwright/test";
import { expect, pairIn, test } from "../fixtures";
import type { Guard } from "../fixtures";
import { noNotice, raiseNotice, secondProfile } from "../support/appPage";
import { answerMenuInThePane, later, openForm, paneHolds, paneKeys, scan, STRICT_TAKEN } from "../support/fleet";
import { conductorRow, sessionRow } from "../support/fleetPage";
import { flickers, recordPress, shape, story } from "../support/frames";
import type { Press } from "../support/frames";
import { uniqueName } from "../support/gateway";
import { arrived, HOLD_S, longStream, onlyQuestions, openStream, option, question, ROW_START, ROW_WAIT_MS, rowButton, setVisibility, takeSelectReports, WRITE_WAIT_MS } from "../support/page";

const OUT = process.env["INBOX_FLICKER_OUT"] ?? "test-results/flicker";
// What is added to each of hera's answers to a paired page, in ms, where INBOX_FLICKER_DELAY_MS names it: a state that lasts
// for as long as hera takes to answer lasts that much longer, as it does on a fleet whose answers are not a loopback's.
const DELAY_MS = Number(process.env["INBOX_FLICKER_DELAY_MS"] ?? "0") || 0;
// Whether pictures are taken in the windows that name times for them (INBOX_FLICKER_SHOTS=1).
const SHOTS = process.env["INBOX_FLICKER_SHOTS"] === "1";
// How long the page is left alone before a window is opened on it, so that what a window holds is the press's own.
const REST_MS = 1_500;
// How long hera has to list a session at its menu before the menu is answered at its terminal (phase2d.spec.ts, LISTED_WAIT_MS).
const LISTED_MS = 15_000;

let count = 0;

// The guard of the test that runs, whose lines are counted at each window: a
// window after which there are more names the press that made the page
// break its policy or write an error.
let watched: Guard | null = null;
let lines = 0;

// One window around `press`, written out and said in a line for each flicker.
async function window(page: Page, info: TestInfo, label: string, press: Press, shots: readonly number[] = []): Promise<void> {
  await page.waitForTimeout(REST_MS);
  // With INBOX_FLICKER_BARE=1 the presses are made and nothing is recorded: what the guard holds after such a run is the presses' own, and none of the recorder's.
  if (process.env["INBOX_FLICKER_BARE"] === "1") {
    await press.act();
    await page.waitForTimeout(press.ms ?? 3_000);
    return;
  }
  const directory = join(OUT, info.project.name);
  mkdirSync(directory, { recursive: true });
  const name = String(count + 1).padStart(2, "0") + "-" + label.replace(/[^a-z0-9]+/gi, "-").toLowerCase();
  const recording = await recordPress(page, label, { ...press, shots: SHOTS && shots.length > 0 ? { atMs: shots, path: (atMs) => join(directory, name + "-at-" + String(atMs) + "ms.png") } : undefined });
  const found = flickers(recording), told = story(recording), held = shape(recording);
  count += 1;
  writeFileSync(join(directory, name + ".json"), JSON.stringify({ label, project: info.project.name, target: recording.target, pressed: recording.pressed, shape: held, flickers: found, story: told, frames: recording.frames, keys: recording.keys, looks: recording.looks,
    started: recording.started }) + "\n");
  const now = watched === null ? 0 : watched.violations.length + watched.console.length + watched.errors.length + watched.foreign.length;
  const broke = now > lines ? ["   guard       " + String(now - lines) + " line(s) more in the guard since the window before: " + JSON.stringify([...(watched?.violations ?? []), ...(watched?.console ?? []), ...(watched?.errors ?? [])].slice(-2))] : [];
  lines = now;
  const said = [
    "== " + info.project.name + " | " + label + " | frames " + String(held.frames) + ", widest gap " + String(held.widestGapMs) + " ms, last change " + String(held.lastChangeMs) + " ms, dom -"
      + String(held.elementsOut) + " +" + String(held.elementsIn) + (recording.target === null ? "" : " | pressed " + recording.target),
    ...broke,
    ...found.map((one) => "   " + one.kind.padEnd(11) + String(one.atMs).padStart(6) + " ms  for " + String(one.forMs).padStart(4) + " ms  " + one.key + "  :: " + one.what),
    ...told.map((line) => "   . " + line),
  ];
  writeFileSync(join(directory, "summary.txt"), said.join("\n") + "\n", { flag: "a" });
  console.log(said.slice(0, 1 + broke.length + found.length).join("\n"));
}

// A device of the test's own at the stream, live. Firefox asks its user
// whether a site may keep its storage (`navigator.storage.persist`), and a
// headless one has no user to answer: the pairing does not wait for the
// answer (core's pairingFlow.ts), so nothing is answered for it here.
async function atTheStream(fresh: Parameters<typeof pairIn>[0], name: string, before: (page: Page) => Promise<void> = () => Promise.resolve()): Promise<Page> {
  const { page } = await pairIn(fresh, uniqueName(name));
  if (DELAY_MS > 0) {
    await fresh.route(/\/v1\//, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, DELAY_MS));
      await route.continue();
    });
  }
  await before(page);
  await openStream(page);
  return page;
}

test.beforeEach(({ guard }) => {
  watched = guard;
  lines = 0;
});

test("aRowOpenedAnAnswerThroughItsHoldAnUndoAndNext", async ({ fresh }, info) => {
  openForm("dev-menu");
  const page = await atTheStream(fresh, "flick-a");
  const menu = question(page, "dev-menu");
  await menu.waitFor({ timeout: ROW_WAIT_MS });
  await window(page, info, "open a row from the stream", { on: menu.getByTestId("row-open"), act: () => menu.getByTestId("row-open").click({ position: ROW_START }) }, [120, 1_500]);
  await option(page, "1").waitFor();
  await window(page, info, "answer an option, the next item shown, through the hold", { on: option(page, "1"), act: () => option(page, "1").click(), ms: 12_000 }, [60, 400]);
  // The same question asked again, opened, answered, and the answer undone inside its hold.
  await paneHolds("dev-menu", STRICT_TAKEN);
  openForm("dev-menu");
  await page.getByTestId("nav-stream").click();
  await arrived(page, menu);
  await menu.getByTestId("row-open").click({ position: ROW_START });
  await option(page, "1").waitFor();
  await page.waitForTimeout(REST_MS);
  await option(page, "1").click();
  const undo = page.getByTestId("strip-undo");
  await undo.waitFor();
  await window(page, info, "undo an answer inside its hold", { on: undo, act: () => undo.click(), ms: 4_000 }, [200, 1_500]);
  const next = page.getByTestId("item-next");
  if (await next.isEnabled().catch(() => false)) await window(page, info, "next, by the item's own control", { on: next, act: () => next.click() });
  const back = page.getByTestId("item-back");
  if (await back.isVisible().catch(() => false)) await window(page, info, "back to the list from an item", { on: back, act: () => back.click() });
  await answerMenuInThePane();
});

// J104: the answer whose next item is a question, read whole ahead of time by the item's own model, where the first
// test's may be a chat, whose messages are its own screen's to bring. The list is held to its questions, dev-menu's
// and dev-permission's among them; dev-menu's is answered on its screen, and the answer undone from the question the
// screen went on to.
test("anOptionAnsweredWithAQuestionNextAndItsUndo", async ({ fresh, guard, browserName }, info) => {
  openForm("dev-menu");
  openForm("dev-permission");
  const page = await atTheStream(fresh, "flick-q");
  // Under a hold that outlasts the first window and the rest before the second, so that the Undo still stands.
  await openStream(page, HOLD_S);
  const menu = question(page, "dev-menu");
  await menu.waitFor({ timeout: ROW_WAIT_MS });
  await question(page, "dev-permission").waitFor({ timeout: ROW_WAIT_MS });
  await onlyQuestions(page);
  await menu.getByTestId("row-open").click({ position: ROW_START });
  await option(page, "1").waitFor();
  await expect(option(page, "1")).toBeEnabled();
  await window(page, info, "answer an option, a question next", { on: option(page, "1"), act: () => option(page, "1").click(), ms: 2_000 }, [60, 400]);
  const undo = page.getByTestId("strip-undo");
  await undo.waitFor();
  await window(page, info, "undo that answer, from the question that followed", { on: undo, act: () => undo.click(), ms: 4_000 }, [200, 1_500]);
  await takeSelectReports(guard, browserName, 1);
  await answerMenuInThePane();
});

test("aReplysSheetOpenedTypedAndSentAndARowMarkedRead", async ({ fresh }, info) => {
  const phone = info.project.name.endsWith("-phone");
  openForm("dev-menu");
  const page = await atTheStream(fresh, "flick-b");
  const menu = question(page, "dev-menu");
  await menu.waitFor({ timeout: ROW_WAIT_MS });
  // A row marked read, another than the menu's: by its own button under a pointer that hovers, and on a phone from the item's menu.
  if (phone) {
    await page.locator('[data-testid="row"][data-item^="stq:"]').first().getByTestId("row-open").click({ position: ROW_START });
    const more = page.getByTestId("item-menu");
    await expect(more).toBeEnabled();
    await more.click();
    const read = page.getByTestId("menu-read");
    await read.waitFor();
    await window(page, info, "mark read, from the item's menu, through its hold", { on: read, act: () => read.click(), ms: 9_000 });
    await page.getByTestId("nav-stream").click();
    await menu.waitFor();
  } else {
    // Each of the other rows is named by its own item and not by its place, from the last up: a row that comes or
    // goes between the hover and the press then puts no other row under the name, whose own buttons, not under the
    // pointer, would take no press (base.css, .row-actions).
    const ids = await page.locator('[data-testid="row"]:not([data-item="' + ((await menu.getAttribute("data-item")) ?? "") + '"])')
      .evaluateAll((all) => all.map((row) => row.getAttribute("data-item") ?? ""));
    for (const id of ids.reverse()) {
      const other = page.locator('[data-testid="row"][data-item="' + id + '"]');
      if ((await other.count()) === 0) continue;
      await other.hover();
      const read = rowButton(other, "read");
      if (!(await read.isVisible().catch(() => false))) continue;
      await window(page, info, "mark read, by the row's own button, through its hold", { on: read, act: () => read.click(), ms: 9_000 });
      break;
    }
  }
  await menu.getByTestId("row-open").click({ position: ROW_START });
  const reply = page.getByTestId("escape-reply");
  await reply.waitFor();
  // The Reply is offered once hera has listed the session at its menu.
  await expect(reply).toBeEnabled({ timeout: LISTED_MS });
  await window(page, info, "open the Reply's sheet", { on: reply, act: () => reply.click() });
  const field = page.getByTestId("sheet-text");
  await field.waitFor();
  await window(page, info, "type into the Reply's sheet", { on: field, act: () => field.pressSequentially("Use the strict one.", { delay: 40 }) });
  const send = page.getByTestId("sheet-send");
  await window(page, info, "send the Reply, the next item shown, through its hold", { on: send, act: () => send.click(), ms: 12_000 }, [200, 1_500, 3_800]);
  await answerMenuInThePane();
});

test("theStreamsFilterItsRefreshAndTheFiveEntries", async ({ fresh, guard, browserName }, info) => {
  openForm("dev-menu");
  const page = await atTheStream(fresh, "flick-c");
  const menu = question(page, "dev-menu");
  await menu.waitFor({ timeout: ROW_WAIT_MS });
  // A status line of the page's own, printed and cleared with nothing else done: Copy id of a row's menu, which a pointer that hovers has.
  if (!info.project.name.endsWith("-phone")) {
    await menu.hover();
    const more = menu.getByTestId("row-more");
    await window(page, info, "open a row's menu", { on: more, act: async () => { await menu.hover(); await more.click(); } });
    const copy = menu.getByTestId("row-menu").locator('[data-testid="menu-item"][data-action="copy"]');
    await window(page, info, "Copy id: the page's notice printed and cleared", { on: copy, act: () => copy.click(), ms: 5_000 });
  }
  const opener = page.getByTestId("filter-open");
  await window(page, info, "open the stream's filter", { on: opener, act: () => opener.click() });
  const polls = page.locator('[data-testid="filter-kind"][data-kind="poll"]');
  await window(page, info, "tick a kind in the filter", { on: polls, act: () => polls.check() });
  const done = page.getByTestId("filter-done");
  await window(page, info, "close the filter with Done", { on: done, act: () => done.click() });
  const refresh = page.getByTestId("stream-refresh");
  await window(page, info, "Refresh, with a filter set", { on: refresh, act: () => refresh.click() });
  const clear = page.getByTestId("filter-clear");
  if (await clear.isVisible().catch(() => false)) await window(page, info, "clear the filter", { on: clear, act: () => clear.click() });
  await window(page, info, "Refresh, with no filter", { on: refresh, act: () => refresh.click() });
  for (const entry of ["nav-fleet", "nav-history", "nav-health", "nav-settings", "nav-stream", "nav-fleet", "nav-history", "nav-stream"]) {
    const control = page.getByTestId(entry);
    await window(page, info, "go to " + entry.slice("nav-".length), { on: control, act: () => control.click(), ms: 3_500 });
  }
  // WebKit's own report of each select it draws (support/page.ts, takeSelectReports), taken in one: the filter's sheet was drawn once, with four, and Settings once, with one.
  await takeSelectReports(guard, browserName, 1, 5);
  await answerMenuInThePane();
});

// The page put away and shown again, as a tab he leaves and comes back to: each owes the list a fresh open, through
// which the list stays drawn (stream/stable.ts, `reopen(true)`). The windows say how many of the rows in view were
// drawn by new nodes, and whether the list passed through its `Loading`.
test("aPagePutAwayAndShownAgain", async ({ fresh }, info) => {
  openForm("dev-menu");
  const page = await atTheStream(fresh, "flick-h");
  await question(page, "dev-menu").waitFor({ timeout: ROW_WAIT_MS });
  await window(page, info, "the page put away", { act: () => setVisibility(page, "hidden"), ms: 3_000 });
  await window(page, info, "the page shown again", { act: () => setVisibility(page, "visible"), ms: 5_000 });
  await answerMenuInThePane();
});

test("aQuestionThatArrivesAndOneAnsweredAtItsTerminalWhileShown", async ({ fresh }, info) => {
  await answerMenuInThePane();
  const page = await atTheStream(fresh, "flick-d");
  const menu = question(page, "dev-menu");
  await page.waitForTimeout(6_000);
  await window(page, info, "a question arrives while the list is shown", { act: () => openForm("dev-menu"), ms: 12_000 });
  await arrived(page, menu);
  await menu.getByTestId("row-open").click({ position: ROW_START });
  await option(page, "1").waitFor();
  await page.waitForTimeout(LISTED_MS);
  await window(page, info, "the item on screen is answered at its terminal", {
    act: () => {
      paneKeys("dev-menu", ["1", "Enter"]);
      scan();
    },
    ms: 25_000,
  });
});

// How many rows the long list is given besides the fleet's own, and how many of them are questions.
const LONG_ROWS = 14;
const LONG_QUESTIONS = 4;
// How long a window stays open on an update of hera's that no press made.
const UPDATE_MS = 12_000;

test("updatesThatArriveWithNothingPressed", async ({ fresh }, info) => {
  const phone = info.project.name.endsWith("-phone");
  await answerMenuInThePane();
  let end: () => Promise<void> = () => Promise.resolve();
  const page = await atTheStream(fresh, "flick-e", async (made) => {
    end = await longStream(made, LONG_ROWS, LONG_QUESTIONS);
  });
  try {
    await expect.poll(() => page.getByTestId("row").count(), { message: "the rows of the long list", timeout: ROW_WAIT_MS }).toBeGreaterThanOrEqual(LONG_ROWS);
    // From 700 CSS pixels the list and an item stand side by side: the steward's question is opened, and both are read. A phone shows the list.
    if (!phone) {
      await page.locator('[data-testid="row"][data-item^="stq:"]').first().getByTestId("row-open").click({ position: ROW_START });
      await option(page, "A").waitFor();
    }
    await window(page, info, "nothing pressed, a long list", { act: () => undefined, ms: UPDATE_MS });
    await window(page, info, "a notice arrives, nothing pressed", { act: () => raiseNotice("the flicker probe's own reason"), ms: UPDATE_MS });
    await window(page, info, "the notice ends, nothing pressed", { act: () => { noNotice(); scan(); }, ms: UPDATE_MS });
    // What it says ends with a question, so that its chat stays in the stream (J82): a line that asks nothing takes the
    // chat's row out of the list, and the test after this one, which opens a chat from its row, then finds none.
    await window(page, info, "a session says more, nothing pressed", { act: () => { later("dev-prose", "One more line, from the flicker probe?", { unposted: true }); scan(); }, ms: UPDATE_MS });
    await window(page, info, "a question arrives in a long list, nothing pressed", { act: () => openForm("dev-menu"), ms: UPDATE_MS });
  } finally {
    noNotice();
    await end();
    await answerMenuInThePane();
  }
});

// How long two pairings have to raise their alarms on a page that is live (health.spec.ts, ALARM_WAIT_MS, twice).
const ALARMS_MS = 60_000;

test("aSessionsAndAStewardsDetailAndAChatWhoseSessionSaysMore", async ({ fresh }, info) => {
  openForm("dev-menu");
  const page = await atTheStream(fresh, "flick-f");
  await question(page, "dev-menu").waitFor({ timeout: ROW_WAIT_MS });
  await page.getByTestId("nav-fleet").click();
  // A session that needs John, whose detail has its open item's panel over the foot's Pane and Chat.
  const session = sessionRow(page, "dev-menu").getByTestId("row-open");
  await session.waitFor();
  await window(page, info, "open a session's detail from the Fleet", { on: session, act: () => session.click(), ms: 4_000 });
  await openStream(page);
  await page.getByTestId("nav-fleet").click();
  // The steward's, with its two digest buttons and the panel of its question.
  const steward = conductorRow(page, "dev-steward").getByTestId("row-open");
  await steward.waitFor();
  // Brought into view before the window, so that the window holds the press and no scroll of the list's.
  await steward.scrollIntoViewIfNeeded();
  await window(page, info, "open the steward's detail from the Fleet", { on: steward, act: () => steward.click(), ms: 4_000 });
  await openStream(page);
  // A chat, opened from its row; and then what its session says while the chat is shown.
  const chat = page.locator('[data-testid="row"][data-kind="chat"]').first();
  await chat.waitFor({ timeout: ROW_WAIT_MS });
  const title = (await chat.getByTestId("row-title").textContent()) ?? "";
  await window(page, info, "open a chat from the stream", { on: chat.getByTestId("row-open"), act: () => chat.getByTestId("row-open").click({ position: ROW_START }), ms: 4_000 });
  await window(page, info, "the chat's session says more, nothing pressed", { act: () => { later(title, "One more line in the chat, from the flicker probe?", { unposted: true }); scan(); }, ms: UPDATE_MS });
  await answerMenuInThePane();
});

test("healthWithTwoAlarmsAndOneAcknowledged", async ({ page, fresh }, info) => {
  await openStream(page);
  // Two browsers paired elsewhere while this page is live, the second in the first one's place: each raises its alarm here (health.spec.ts).
  const first = await secondProfile(fresh);
  await first.page.close();
  await secondProfile(fresh);
  await expect(page.getByTestId("freshness")).toHaveAttribute("data-alarms", "2", { timeout: ALARMS_MS });
  const health = page.getByTestId("nav-health");
  await window(page, info, "go to Health, two alarms standing", { on: health, act: () => health.click(), ms: 3_500 });
  const upper = page.getByTestId("alarm").first().getByTestId("alarm-ack");
  await expect(upper).toBeEnabled();
  await window(page, info, "acknowledge the upper of two alarms", { on: upper, act: () => upper.click(), ms: 3_500 });
  const lower = page.getByTestId("alarm-ack");
  await expect(lower).toBeEnabled();
  await lower.click();
  await expect(page.getByTestId("alarms")).toHaveCount(0);
});

test("aLetterSentFromTheStewardsLetterSheetAndUndone", async ({ fresh }, info) => {
  const page = await atTheStream(fresh, "flick-h");
  // A hold long enough that the Undo after the window is inside it.
  await openStream(page, HOLD_S);
  const asked = page.locator('[data-testid="row"][data-item^="stq:"]').first();
  await asked.waitFor({ timeout: ROW_WAIT_MS });
  await asked.getByTestId("row-open").click({ position: ROW_START });
  const reply = page.getByTestId("escape-reply");
  await expect(reply).toBeEnabled({ timeout: LISTED_MS });
  await window(page, info, "open the steward's letter sheet", { on: reply, act: () => reply.click() });
  const letter = page.getByTestId("sheet-letter").and(page.locator('[data-key="A"]'));
  await window(page, info, "choose a letter in the sheet", { on: letter, act: () => letter.click() });
  const send = page.getByTestId("sheet-send");
  await window(page, info, "send the letter, into its hold", { on: send, act: () => send.click(), ms: 1_500 });
  // Undone inside the hold: nothing reaches the steward, and its question stands.
  await page.getByTestId("strip-undo").click();
  await expect(reply).toBeEnabled({ timeout: WRITE_WAIT_MS });
});
