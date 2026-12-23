// hera's Auto-approve in Settings, in a browser (John's word of 2026-12-03:
// "a global checkbox labelled 'Auto-approve'"), against the development
// gateway's own side of it (C3.9, C8.22), in both engines: the box as hera
// has it, a tick that asks her and turns when she has answered, the same
// tick heard by a page of a second device through its stream's health frame
// alone, her refusal said beside the box, and the box with hera out of
// reach. And that nothing under the block moves through any of it: the
// place of the setting under it is read before and after each step.
//
// The setting is the gateway's, one value for every device and every test
// of the run: each test leaves it off, as it found it (`leftOff`), whatever
// became of the test. Each test pairs a device of its own, since what a
// page heard of the setting is kept with its profile; the second device is
// the worker's. The one answer of hera's that no press provokes, her
// refusal, is staged on its way to the page, once.
//
// Settings draws one select, and WebKit reports each select it draws
// (support/appPage.ts, takeSettingsReports): every test counts its drawings
// of Settings and takes exactly those reports.
//
// And what the setting does, on the one session of the fixture fleet whose
// own call the development gateway reads itself, dev-approve (`ownCall` of
// support/fleet.ts; every other question of the fleet's is a router's card,
// which Auto-approve never takes). With the setting off its question is a
// row with its two answers, and his own Approve goes as any answer. With it
// on, the next such question is approved by hera within one pass of hers:
// it is never a row, in any drawing of the list from before the question is
// asked until after it is approved, the title's number never counts it, and
// Read lists it under her line, with the option's label in its key's place,
// `Auto-approved: Approve \u00B7 HH:MM`, in none of his
// day's numbers; and its own screen, opened from that row, says the same in
// its bar and offers no answer, no escape and no Undo. A question the risk vocabulary classes protected is a row
// as before, and is never approved. And unticked, the next plain question
// is a row again. Each of the four ends the session and leaves the setting
// off, whatever became of it. What is typed into dev-approve's pane: his
// own Approve of the first, by hera; her approvals of the second and of the
// fourth's first question; and a Reject at the terminal, by the test as John
// there, of the third's question and the fourth's second, so that neither
// stands for the tests that follow.
//
// And Auto-approve's second box, "Auto-allow even for risky operations"
// (John's J247 of 2026-12-20; CC-222): under Auto-approve's, as hera has
// it, taking no press while Auto-approve is off and kept as he set it
// meanwhile, a tick of its own call; and with both on, the next protected
// question of dev-approve's is approved by hera and is never a row. Each
// test leaves it off too (`leftOff`), and Auto-approve's line beside it
// says that a protected question comes to him unless it is checked.
import type { BrowserContext, Locator, Page, Route } from "@playwright/test";
import { decisionSummary } from "../src/core/lines";
import { fixture } from "../test/support/node";
import { expect, LIVE_WAIT_MS, pairIn, takeLines, test } from "./fixtures";
import { openHistory, openSettings, takeSettingsReports, toTheStream } from "./support/appPage";
import { digestOf, objectOf } from "./support/digest";
import { endOwnCall, ownCall, paneKeys, paneText } from "./support/fleet";
import { coloursOf, ratioOf, tokenColour } from "./support/look";
import { uniqueName } from "./support/gateway";
import { alter, goOffline, goOnline, live, member, openStream, RECORDED_WAIT_MS, rowButton, setVisibility, takeCutLines, watch, WRITE_ID } from "./support/page";
import type { Watched } from "./support/page";

// The block's own words (src/core/lines.ts): its line as the development gateway has it, with the second box under it (CC-222).
const LABEL = "Auto-approve", PROTECTED_LABEL = "Auto-allow even for risky operations";
const SAYS = "Approves a session's plain approve-or-not and authorize-or-not questions for you, and sends the one reply that an agent asks for where it approves or says to go on. Protected ones still come to you unless the box below is checked, and each approval is listed under Read.";
// The setting's two calls (C3.9), and the second box's own.
const SET = "/v1/settings/auto-approve", SETTINGS = "/v1/settings", SET_PROTECTED = "/v1/settings/auto-approve-protected";
// hera's line for a call out of form (the gateway's vocab.py), and the browser's own line in the console for that answer.
const MALFORMED = "Malformed request.";
const BAD_REQUEST_LINE = "Failed to load resource: the server responded with a status of 400 (Bad Request)";
// How long a test looks for a request that must not have gone.
const NOTHING_SENT_MS = 1_500;
// How long a page is given to hear hera's health frame of a change: she sends it as the setting is set.
const FRAME_WAIT_MS = 10_000;
// How far two measures of one place may differ, in CSS pixels.
const SAME_PX = 0.5;

const block = (page: Page): Locator => page.getByTestId("auto-approve");
const box = (page: Page): Locator => page.getByTestId("auto-approve-toggle");
const line = (page: Page): Locator => page.getByTestId("auto-approve-line");
const second = (page: Page): Locator => page.getByTestId("auto-approve-protected-toggle");
const secondLine = (page: Page): Locator => page.getByTestId("auto-approve-protected-line");

// A device of the test's own, paired in `fresh`, at Settings, live, its box as hera has it, off: its page and its id.
async function atSettings(fresh: BrowserContext): Promise<{ page: Page; deviceId: string }> {
  const { page, deviceId } = await pairIn(fresh, uniqueName("auto"));
  await openStream(page);
  await openSettings(page);
  await live(page);
  await expect(box(page)).toBeEnabled();
  await expect(box(page), "the run's gateway has Auto-approve off between tests").not.toBeChecked();
  await expect(second(page), "and its second box off, which takes no press while Auto-approve is off").not.toBeChecked();
  await expect(second(page)).toBeDisabled();
  return { page, deviceId };
}

// The setting is put back off through `page`, where it reads on and the box can be pressed, so that the next test finds it as this one did; and
// its second box first, which takes a press only while Auto-approve is on.
async function leftOff(page: Page): Promise<void> {
  if (page.isClosed() || await box(page).count() === 0 || !(await box(page).isEnabled())) return;
  if (await second(page).count() > 0 && await second(page).isChecked()) {
    if (!(await box(page).isChecked())) await box(page).click();
    await expect(box(page)).toBeChecked();
    await expect(second(page)).toBeEnabled();
    await second(page).click();
    await expect(second(page)).not.toBeChecked();
  }
  if (!(await box(page).isChecked())) return;
  await box(page).click();
  await expect(box(page)).not.toBeChecked();
}

// Where the block stands and how tall it is, and where the setting under it begins, in the window.
function places(page: Page): Promise<{ top: number; height: number; under: number }> {
  return block(page).evaluate((own) => {
    const next = own.nextElementSibling;
    if (next === null) throw new Error("Settings draws nothing under Auto-approve");
    const box = own.getBoundingClientRect();
    return { top: box.top, height: box.height, under: next.getBoundingClientRect().top };
  });
}

function expectStill(now: { top: number; height: number; under: number }, before: { top: number; height: number; under: number }, when: string): void {
  for (const key of ["top", "height", "under"] as const) expect(Math.abs(now[key] - before[key]), "the block's " + key + " " + when).toBeLessThanOrEqual(SAME_PX);
}

// What the pages of `seen` sent to set the setting, each as its `enabled` and its id; and what hera answered to each: its status and the setting it gave back.
function sets(seen: Watched): { enabled: unknown; writeId: unknown }[] {
  return seen.bodies("POST", SET).map((body) => ({ enabled: member(body, "enabled"), writeId: member(body, "write_id") }));
}
function answers(seen: Watched): { status: number; held: unknown }[] {
  return seen.responses("POST", SET).map((answer) => ({ status: answer.status, held: answer.status === 200 ? member(answer.json, "auto_approve") : null }));
}

test("theBoxIsNamedAndSaysWhatItDoesAndATickAsksHeraAndTurnsWhenSheAnswers", async ({ fresh, guard, browserName }) => {
  const seen = watch(fresh);
  const { page, deviceId } = await atSettings(fresh);
  try {
    // One checkbox, named as he named it, with its line; as hera has it, off, and his to press. Her settings were read when Settings showed.
    // Since CC-222 the block holds its second box's label too, under Auto-approve's.
    await expect(block(page).locator("label")).toHaveText([LABEL, PROTECTED_LABEL]);
    await expect(page.getByTestId("auto-approve-says")).toHaveText(SAYS);
    await expect(line(page)).toHaveCount(0);
    await expect.poll(() => seen.responses("GET", SETTINGS).map((answer) => answer.status), "her settings are read when Settings shows").toContain(200);
    const before = await places(page);

    // A tick: one write, of `enabled` and an id of its own, which hera takes in this device's name, and the box is ticked once she has answered.
    await box(page).click();
    await expect(box(page)).toBeChecked();
    await expect(box(page)).toBeEnabled();
    expect(sets(seen)).toEqual([{ enabled: true, writeId: expect.stringMatching(WRITE_ID) }]);
    await expect.poll(() => answers(seen), "hera's answer to the tick").toEqual([{ status: 200, held: { enabled: true, changed_at: expect.any(String), changed_by: deviceId } }]);
    expectStill(await places(page), before, "after the tick");

    // And off again: a second write under another id.
    await box(page).click();
    await expect(box(page)).not.toBeChecked();
    expect([sets(seen).map((sent) => sent.enabled), new Set(sets(seen).map((sent) => sent.writeId)).size]).toEqual([[true, false], 2]);
    await expect.poll(() => answers(seen).map((answer) => [answer.status, member(answer.held, "enabled")]), "hera's answers to both").toEqual([[200, true], [200, false]]);
    expectStill(await places(page), before, "after the second press");
  } finally {
    await leftOff(page);
  }
  await takeSettingsReports(guard, browserName, 1);
});

// John's J247 of 2026-12-20 (CC-222): the second box under Auto-approve's, which takes a press only while Auto-approve is on, and keeps what
// he set while it is off.
test("theSecondBoxStandsUnderAutoApproveTakesAPressOnlyWhileItIsOnAndATickAsksHera", async ({ fresh, guard, browserName }) => {
  const seen = watch(fresh);
  const { page, deviceId } = await atSettings(fresh);
  const sent = (): unknown[] => seen.bodies("POST", SET_PROTECTED).map((body) => member(body, "enabled"));
  const held = (): unknown[][] => seen.responses("POST", SET_PROTECTED).map((answer) =>
    [answer.status, member(member(answer.json, "auto_approve_protected"), "enabled"), member(member(answer.json, "auto_approve_protected"), "changed_by")]);
  try {
    // Under Auto-approve's, named as he named it, off as hera has it, with no line; and with Auto-approve off a press sends nothing.
    await expect(block(page).locator("label").nth(1)).toHaveText(PROTECTED_LABEL);
    await expect(secondLine(page)).toHaveCount(0);
    const before = await places(page);
    await second(page).click({ force: true });
    await page.waitForTimeout(NOTHING_SENT_MS);
    expect(sent(), "a press of the second box while Auto-approve is off").toEqual([]);
    await expect(second(page)).not.toBeChecked();

    // Auto-approve on: the second box takes a press, which asks hera by its own call and turns once she has answered.
    await box(page).click();
    await expect(box(page)).toBeChecked();
    await expect(second(page)).toBeEnabled();
    await second(page).click();
    await expect(second(page)).toBeChecked();
    await expect(second(page)).toBeEnabled();
    expect(sent()).toEqual([true]);
    await expect.poll(held, "hera's answer to the tick").toEqual([[200, true, deviceId]]);
    expectStill(await places(page), before, "after the second box's tick");

    // Auto-approve off: the second box is as hera keeps it, ticked, and takes no press; on again, it is as he left it.
    await box(page).click();
    await expect(box(page)).not.toBeChecked();
    await expect(second(page)).toBeDisabled();
    await expect(second(page)).toBeChecked();
    expectStill(await places(page), before, "with Auto-approve off");
    await box(page).click();
    await expect(box(page)).toBeChecked();
    await expect(second(page)).toBeEnabled();
    await expect(second(page)).toBeChecked();

    // Unticked: a second write of its own, under another id.
    await second(page).click();
    await expect(second(page)).not.toBeChecked();
    expect([sent(), new Set(seen.bodies("POST", SET_PROTECTED).map((body) => member(body, "write_id"))).size]).toEqual([[true, false], 2]);
    await expect.poll(() => held().map((answer) => answer[1]), "hera's answers to both").toEqual([true, false]);
    expectStill(await places(page), before, "after the second box's second press");
  } finally {
    await leftOff(page);
  }
  await takeSettingsReports(guard, browserName, 1);
});

test("aTickOnOneDeviceIsHeardByASecondThroughItsHealthFrameAlone", async ({ fresh, profile, guard, browserName }) => {
  const { page: first } = await atSettings(fresh);
  const heard = watch(profile.context);
  const second = await profile.context.newPage();
  try {
    await openStream(second);
    await openSettings(second);
    await live(second);
    await expect(box(second)).toBeEnabled();
    await expect(box(second)).not.toBeChecked();
    const before = await places(second);
    // What the second device has asked of hera so far: after this it asks for no sync and reads no settings, and writes nothing.
    await expect.poll(() => heard.responses("GET", SETTINGS).length, "the second device's own read, when its Settings showed").toBeGreaterThanOrEqual(1);
    const asked = (): string[] => [...heard.paths("GET").filter((path) => path === "/v1/sync" || path === SETTINGS), ...heard.paths("POST").filter((path) => path === SET)];
    const askedBefore = asked();

    await box(first).click();
    await expect(box(first)).toBeChecked();
    // hera's `health` frame of the change, on the second device's open stream, turns its box: nothing was pressed there, and nothing asked.
    await expect(box(second), "the second device's box follows by its stream").toBeChecked({ timeout: FRAME_WAIT_MS });
    await expect(box(second)).toBeEnabled();
    expect(asked(), "the second device asked hera for no sync and no settings, and set nothing").toEqual(askedBefore);
    expectStill(await places(second), before, "on the second device, when hera said the change");

    // Turned off from the second device, and the first follows by its own stream, though it made the change before.
    await box(second).click();
    await expect(box(second)).not.toBeChecked();
    await expect(box(first), "the first device's box follows by its stream").not.toBeChecked({ timeout: FRAME_WAIT_MS });
    expect(sets(heard).map((sent) => sent.enabled)).toEqual([false]);
    await expect.poll(() => answers(heard).map((answer) => [answer.status, member(answer.held, "enabled"), member(answer.held, "changed_by")])).toEqual([[200, false, profile.deviceId]]);
  } finally {
    await leftOff(first);
    await second.close();
  }
  await takeSettingsReports(guard, browserName, 2);
});

test("herRefusalIsSaidBesideTheBoxWhichStaysAsSheHasItAndNothingMoves", async ({ fresh, guard, browserName }) => {
  const { page } = await atSettings(fresh);
  try {
    const before = await places(page);
    // hera's answer to the next set is 400 `malformed`, staged once on its way: the call does not reach her.
    await page.route((url) => url.pathname === SET, (route) => route.fulfill({ status: 400, contentType: "application/json",
      body: JSON.stringify({ error: { code: "malformed", reason: MALFORMED, args: {}, retry_after_s: null } }) }), { times: 1 });
    await box(page).click();
    await expect(line(page)).toHaveText(MALFORMED);
    await expect(line(page)).toHaveAttribute("data-tone", "attention");
    await expect(box(page)).not.toBeChecked();
    await expect(box(page)).toBeEnabled();
    expectStill(await places(page), before, "under hera's refusal");
    expect(takeLines(guard, BAD_REQUEST_LINE), "the browser's line for the staged refusal").toBe(1);
    // The next press begins with no line, and hera takes it.
    await box(page).click();
    await expect(box(page)).toBeChecked();
    await expect(line(page)).toHaveCount(0);
    expectStill(await places(page), before, "once the line has gone");
  } finally {
    await leftOff(page);
  }
  await takeSettingsReports(guard, browserName, 1);
});

test("withHeraOutOfReachTheBoxSaysWhyAndTakesNoPress", async ({ fresh, guard, browserName }) => {
  const seen = watch(fresh);
  const { page } = await atSettings(fresh);
  try {
    await box(page).click();
    await expect(box(page)).toBeChecked();
    const before = await places(page);
    await goOffline(page);
    try {
      // As she last had it, disabled, under the connection's own line; a press sends nothing.
      await expect(box(page)).toBeDisabled();
      await expect(box(page)).toBeChecked();
      await expect(line(page)).toHaveText(/^Offline/);
      await expect(line(page)).not.toHaveAttribute("data-tone", "attention");
      expectStill(await places(page), before, "with hera out of reach");
      await box(page).click({ force: true });
      await page.waitForTimeout(NOTHING_SENT_MS);
      expect(sets(seen)).toHaveLength(1);
    } finally {
      await goOnline(page);
    }
    await expect(box(page)).toBeEnabled();
    await expect(box(page)).toBeChecked();
    await expect(line(page)).toHaveCount(0);
    expectStill(await places(page), before, "once hera is heard again");
  } finally {
    await leftOff(page);
  }
  // The browser's own lines for the calls that were cut while she was out of reach.
  takeCutLines(guard);
  await takeSettingsReports(guard, browserName, 1);
});

// dev-approve's own call, in its two forms, and what its pane says once the call is answered Approve (the fleet's panes.py).
const OWN = "dev-approve";
const PLAN = "Shall I go on with the fixture plan as written?", BUILD = "Shall I deploy the fixture build as written?";
const APPROVED = "Approved: going on with the plan as written.", REJECTED = "Rejected: nothing was changed.";
// How long hera is given to read the call and say so: she reads it within about 10 s and a tick (16 to 25 s, as measured).
const OWN_WAIT_MS = 60_000;
// How long a question that is his to answer is watched for an answer nobody gave: longer than hera took to approve one.
const STAYS_MS = 20_000;
// How long the list is watched on after hera's approval is in the pane, for her word of it to reach the page.
const AFTER_MS = 6_000;
// How long the title may count one more than the list draws: the drawing or two in which it follows a row that went.
const OVER_MS = 1_000;
// A test of the own call waits for hera's reading, and for the session's end to be heard by the next.
const OWN_TEST_MS = 300_000;

// The rows of the list that are dev-approve's items.
function ownRows(page: Page): Locator {
  return page.locator('[data-testid="row"][data-item]').filter({ has: page.getByTestId("row-title").and(page.getByText(OWN, { exact: true })) });
}
// The answers a row offers, by their words, in order.
const answersOf = (row: Locator): Locator => row.locator('[data-testid="row-action"][data-action^="answer:"]');

// A device of the test's own, paired in `fresh`, at the stream, live, whose list holds no row of dev-approve's: one
// that a test before left open is gone once hera has heard that its session ended.
async function atTheStream(fresh: BrowserContext): Promise<Page> {
  const { page } = await pairIn(fresh, uniqueName("auto"));
  await openStream(page);
  await expect(ownRows(page), "no question of dev-approve's stands from before").toHaveCount(0, { timeout: OWN_WAIT_MS });
  return page;
}

// The setting ticked, or unticked, in Settings, as hera then has it, and its second box ticked too where `protectedToo` says; and the stream again.
async function setTo(page: Page, on: boolean, protectedToo: boolean = false): Promise<void> {
  await openSettings(page);
  await live(page);
  await expect(box(page)).toBeEnabled();
  if (await box(page).isChecked() !== on) await box(page).click();
  await (on ? expect(box(page)).toBeChecked() : expect(box(page)).not.toBeChecked());
  await expect(box(page)).toBeEnabled();
  if (protectedToo) {
    await expect(second(page)).toBeEnabled();
    if (!(await second(page).isChecked())) await second(page).click();
    await expect(second(page)).toBeChecked();
    await expect(second(page)).toBeEnabled();
  }
  await toTheStream(page);
}

// A question of dev-approve's that stands is answered Reject at its terminal, as John would there, and its row goes:
// a session ended over an open call leaves its item standing for the tests that follow, since hera lets go of it only
// in her own time.
async function rejectedInThePane(page: Page): Promise<void> {
  paneKeys(OWN, ["Down", "Enter"]);
  await expect.poll(() => paneText(OWN), "the pane takes Reject").toContain(REJECTED);
  await expect(ownRows(page), "the row of a question answered at its terminal goes").toHaveCount(0, { timeout: OWN_WAIT_MS });
}

// The session ended and the setting off, whatever became of the test: what each of the own call's tests leaves.
async function ended(page: Page): Promise<void> {
  endOwnCall();
  await openSettings(page);
  await leftOff(page);
}

// The name, on a page's window, of what a watch of the list saw.
const WATCHED = "inboxE2eOwnRows";
interface Seen { rows: string[]; titles: string[]; overMs: number }

// In the page: from now on every drawing of the document is read, and ten times a second besides. Each row of the
// list whose title is `title`, an item's or a row of what was, is kept by its item, with each title the document
// had; and `overMs` is the longest the title's number stood above the number of items the list drew. The title
// counts what the Inbox lists, so the two are one number but for the drawing between a row's going and the title's
// following it: an item that was counted and never drawn would hold the title one above the list for as long as
// it stood open. Other sessions' questions may come and go meanwhile, and move both.
function watchInPage(asked: { name: string; title: string }): void {
  const seen: Seen = { rows: [], titles: [], overMs: 0 };
  Reflect.set(window, asked.name, seen);
  let since: number | null = null;
  const look = (): void => {
    for (const row of document.querySelectorAll('[data-testid="row"]')) {
      if (row.querySelector('[data-testid="row-title"]')?.textContent !== asked.title) continue;
      const item = row.getAttribute("data-item") ?? "a row of what was";
      if (!seen.rows.includes(item)) seen.rows.push(item);
    }
    if (!seen.titles.includes(document.title)) seen.titles.push(document.title);
    const counted = Number(/^\((\d+)\) /.exec(document.title)?.[1] ?? 0), now = performance.now();
    if (counted > document.querySelectorAll('[data-testid="row"][data-item]').length) {
      since ??= now;
      seen.overMs = Math.max(seen.overMs, now - since);
    } else since = null;
  };
  look();
  new MutationObserver(look).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  window.setInterval(look, 100);
}

// The list of `page` watched from now on, in every drawing, for a row of dev-approve's; what it saw, when asked.
async function watchOwnRows(page: Page): Promise<() => Promise<Seen>> {
  await page.evaluate(watchInPage, { name: WATCHED, title: OWN });
  return () => page.evaluate((name) => Reflect.get(window, name) as Seen, WATCHED);
}

// The number the page's title counts: `(3) Inbox` is 3, and `Inbox` none (the count first since J224; `Inbox (3)` until then).
function counted(title: string): number {
  const found = /^(?:\((\d+)\) )?Inbox$/.exec(title);
  if (found === null) throw new Error("the page's title is not the Inbox's: " + title);
  return found[1] === undefined ? 0 : Number(found[1]);
}

// His day's numbers as Read's line gives them, on Read once it holds the day whole, which is when it draws the line:
// what he handled, answered himself, what was answered elsewhere, and what he read.
async function dayNumbers(page: Page): Promise<number[]> {
  const today = page.getByTestId("history-today");
  await expect(today, "Read's line of the day").toHaveCount(1, { timeout: LIVE_WAIT_MS });
  return ((await today.textContent())?.match(/\d+/g) ?? []).map(Number);
}

test("withTheSettingOffASessionsOwnQuestionIsARowWithItsTwoAnswersAndHisApproveGoes", async ({ fresh }) => {
  test.setTimeout(OWN_TEST_MS);
  const page = await atTheStream(fresh);
  try {
    const before = counted(await page.title());
    ownCall();
    const row = ownRows(page);
    await expect(row, "hera reads the call, and its item is a row").toHaveCount(1, { timeout: OWN_WAIT_MS });
    await expect(row.getByTestId("row-line")).toHaveText(PLAN);
    await expect(answersOf(row)).toHaveText(["Approve", "Reject"]);
    await expect.poll(async () => counted(await page.title()), "the title counts it").toBe(before + 1);
    // Nobody answers it for him: it stands, and the pane's dialog with it, for longer than hera takes to approve one.
    await page.waitForTimeout(STAYS_MS);
    await expect(row).toHaveCount(1);
    expect(paneText(OWN), "the pane of a question nobody has answered").not.toContain(APPROVED);
    // His own Approve, on the row: an answer as any other, typed into the pane by hera.
    await rowButton(row, "answer:1").click();
    await expect(page.getByTestId("strip-line")).toHaveText("Answered Approve \u00B7 " + OWN);
    await expect(page.getByTestId("strip-line")).toHaveText("\u2713 Recorded", { timeout: RECORDED_WAIT_MS });
    await expect.poll(() => paneText(OWN), "the pane takes his Approve").toContain(APPROVED);
  } finally {
    endOwnCall();
  }
});

test("withTheSettingOnTheNextSuchQuestionIsNeverARowAndIsListedUnderReadInNoneOfHisNumbers", async ({ fresh, guard, browserName }) => {
  test.setTimeout(OWN_TEST_MS);
  const page = await atTheStream(fresh);
  try {
    await openHistory(page);
    const numbers = await dayNumbers(page);
    await setTo(page, true);
    // The list is watched from before the question is asked until after hera has approved it, in every drawing.
    const seen = await watchOwnRows(page);
    ownCall();
    await expect.poll(() => paneText(OWN), { message: "hera approves it in the pane, by herself", timeout: OWN_WAIT_MS }).toContain(APPROVED);
    await page.waitForTimeout(AFTER_MS);
    const saw = await seen();
    expect(saw.rows, "the rows of dev-approve's that the list drew at any time").toEqual([]);
    // The title counted nothing the list did not draw, but for the drawing in which the one follows the other.
    expect(saw.overMs, "how long the title's number stood above the list's rows, through " + JSON.stringify(saw.titles)).toBeLessThan(OVER_MS);
    await expect(ownRows(page)).toHaveCount(0);
    await expect.poll(async () => counted(await page.title()) - await page.locator('[data-testid="row"][data-item]').count(),
      "the title's number over the list's rows, with the question approved").toBe(0);

    // Read lists it, under hera's own line, which names what she approved by its label; and his day's numbers are what they were.
    await openHistory(page);
    const listed = page.getByTestId("history-row").filter({ has: page.getByTestId("history-row-title").and(page.getByText(OWN, { exact: true })) }).first();
    await expect(listed.getByTestId("history-reason")).toHaveText(/^Auto-approved: Approve \u00B7 \d{2}:\d{2}$/, { timeout: FRAME_WAIT_MS });
    expect(await dayNumbers(page), "his day's numbers, with an approval of hera's in the day").toEqual(numbers);

    // Its own screen, opened from that row, says the same words in its bar, and offers no answer, no escape and no Undo: nothing that cannot be done there.
    const said = (await listed.getByTestId("history-reason").textContent()) ?? "";
    await listed.getByTestId("row-open").click();
    const item = page.getByTestId("item");
    await expect(item).toHaveAttribute("data-bar", "resolved", { timeout: LIVE_WAIT_MS });
    await expect(item.getByTestId("bar-line")).toHaveText(said);
    for (const control of ["option", "bar-confirm", "escape-reply", "escape-chat", "escape-more", "more-options", "strip-undo"])
      await expect(page.getByTestId(control), "the item's " + control).toHaveCount(0);
  } finally {
    await ended(page);
  }
  await takeSettingsReports(guard, browserName, 2);
});

test("aProtectedQuestionIsARowAsBeforeAndIsNeverApproved", async ({ fresh, guard, browserName }) => {
  test.setTimeout(OWN_TEST_MS);
  const page = await atTheStream(fresh);
  try {
    await setTo(page, true);
    const before = counted(await page.title());
    ownCall({ protected: true });
    const row = ownRows(page);
    await expect(row, "hera reads the call, and leaves it to him").toHaveCount(1, { timeout: OWN_WAIT_MS });
    await expect(row.getByTestId("row-line")).toHaveText(BUILD);
    await expect(row.getByTestId("row-bang"), "the row's mark of a protected question").toHaveCount(1);
    await expect(answersOf(row)).toHaveText(["Approve", "Reject"]);
    await expect.poll(async () => counted(await page.title()), "the title counts it").toBe(before + 1);
    // It stands for longer than hera takes to approve a plain one, and the pane's dialog with it.
    await page.waitForTimeout(STAYS_MS);
    await expect(row).toHaveCount(1);
    expect(paneText(OWN), "the pane of a question that is his alone").not.toContain("Approved:");
    expect(paneText(OWN)).toContain(BUILD);
    await rejectedInThePane(page);
  } finally {
    await ended(page);
  }
  await takeSettingsReports(guard, browserName, 2);
});

// J247 (CC-222): with the second box on as well, a protected question of this shape is approved by hera as a plain one is.
test("withBothBoxesOnAProtectedQuestionIsApprovedByHeraAndIsNeverARow", async ({ fresh, guard, browserName }) => {
  test.setTimeout(OWN_TEST_MS);
  const page = await atTheStream(fresh);
  try {
    await setTo(page, true, true);
    const seen = await watchOwnRows(page);
    ownCall({ protected: true });
    // The pane asks it at once; hera reads a call only after 16 s or more (OWN_WAIT_MS).
    await expect.poll(() => paneText(OWN), { message: "the pane asks the protected question", timeout: 5_000 }).toContain(BUILD);
    await expect.poll(() => paneText(OWN), { message: "hera approves the protected question in the pane, by herself", timeout: OWN_WAIT_MS }).toContain(APPROVED);
    await page.waitForTimeout(AFTER_MS);
    expect((await seen()).rows, "the rows of dev-approve's that the list drew at any time").toEqual([]);
    await expect(ownRows(page)).toHaveCount(0);
  } finally {
    await ended(page);
  }
  await takeSettingsReports(guard, browserName, 2);
});

test("untickedTheNextSuchQuestionIsARowAgain", async ({ fresh, guard, browserName }) => {
  test.setTimeout(OWN_TEST_MS);
  const page = await atTheStream(fresh);
  try {
    // Ticked: hera approves the first, and it is no row.
    await setTo(page, true);
    ownCall();
    await expect.poll(() => paneText(OWN), { message: "hera approves the first in the pane", timeout: OWN_WAIT_MS }).toContain(APPROVED);
    await expect(ownRows(page)).toHaveCount(0);
    // Unticked: the next is his, a row with its two answers, and nobody answers it.
    await setTo(page, false);
    ownCall();
    const row = ownRows(page);
    await expect(row, "hera reads the second call, and its item is a row").toHaveCount(1, { timeout: OWN_WAIT_MS });
    await expect(row.getByTestId("row-line")).toHaveText(PLAN);
    await expect(answersOf(row)).toHaveText(["Approve", "Reject"]);
    await page.waitForTimeout(STAYS_MS);
    await expect(row).toHaveCount(1);
    expect(paneText(OWN), "the pane of the second question").toContain(PLAN);
    await rejectedInThePane(page);
  } finally {
    await ended(page);
  }
  await takeSettingsReports(guard, browserName, 3);
});

// The decision log (John's word of 2026-12-05, J172: "very simple, line-by-line, session names, abbreviated titles, and the abbreviated answer I
// gave. If it was auto-approved, I want that indicated ... it's useful to see when they happen within the flow of my other answers"). hera
// approves a question of dev-approve's by herself, and he approves the next himself. Read's second filter, `Decision log`, then puts the log in
// the rows' place: the two lines of dev-approve's are its newest, his own first, each with its time, the session's title, the question and
// `Approve`, and the mark `auto` on hera's alone, with the words a reader's software hears before her answer. No row of Read is drawn under it,
// and nothing in it takes a press, the focus or a key. Recently Answered and the log are never on together. The log is still on when he comes
// back to Read from an item of the Inbox. At the phone's width a line is one line and nothing reaches past the window's edge.
//
// And the control for the page after stands under the log and brings lines as it brings rows. hera's history here is one short page, so the
// page after is staged on its way to the page: her own first page is given a last item that left the stream a day ago, at which a showing reads
// no further by itself, and a cursor; the page that cursor asks for is the test's own, three answered items of the day before that, held until the
// test has seen the control. hera holds none of the four, and nothing opens them. All four are inside the three days that Read lists
// (HISTORY_REACH_MS of src/core/history/model.ts; until 2026-12-14 the list had no bound, and they were three and four days old).
const STAGED_CURSOR = "the-decision-logs-staged-page";
// How long a row that hera brought is left to stand before his press on it: the list's rest time, twice over and more.
const ROW_RESTS_MS = 1_500;
const OLDER_FROM = 0x5a00_0000;

// An answered item that hera never held: the wire sample `answered` under an id, a tag and a digest of its own, as having left the stream `days` days ago.
async function olderAnswered(place: number, days: number): Promise<Record<string, unknown>> {
  const sample = objectOf(JSON.parse(fixture("answered")));
  const number = (OLDER_FROM + place).toString(16);
  const item = { ...sample, id: "qna:" + number.padStart(12, "0"), tag: number.padStart(16, "0"),
    reason: { ...objectOf(sample["reason"]), at: new Date(Date.now() - days * 86_400_000 - place * 60_000).toISOString() } };
  return { ...item, display_digest: await digestOf({ item }) };
}

test("theDecisionLogListsHisAnswerAndHerasApprovalInOneFlowAndMarksHers", async ({ fresh, guard, browserName }, info) => {
  test.setTimeout(OWN_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const page = await atTheStream(fresh);
  let release: () => void = () => undefined;
  try {
    // Ticked: hera approves the first by herself. Unticked: the second is his, and he approves it.
    await setTo(page, true);
    ownCall();
    await expect.poll(() => paneText(OWN), { message: "hera approves the first in the pane", timeout: OWN_WAIT_MS }).toContain(APPROVED);
    await expect(ownRows(page)).toHaveCount(0);
    await setTo(page, false);
    ownCall();
    const row = ownRows(page);
    await expect(row, "hera reads the second call, and its item is a row").toHaveCount(1, { timeout: OWN_WAIT_MS });
    await expect(answersOf(row)).toHaveText(["Approve", "Reject"]);
    // The row came by another hand: it takes his press once it has stood its rest time, under a pointer that came to it.
    await page.waitForTimeout(ROW_RESTS_MS);
    expect(paneText(OWN), "the pane of the second question, which nobody has answered").not.toContain(APPROVED);
    await row.hover();
    await rowButton(row, "answer:1").click();
    await expect(page.getByTestId("strip-line")).toHaveText("Answered Approve \u00B7 " + OWN);
    await expect(page.getByTestId("strip-line")).toHaveText("\u2713 Recorded", { timeout: RECORDED_WAIT_MS });
    await expect.poll(() => paneText(OWN), "the pane takes his Approve too").toContain(APPROVED);

    // The page after, staged: hera's first page with one older item and a cursor, and the page of that cursor held until `release`.
    const last = await olderAnswered(0, 1), after = await Promise.all([1, 2, 3].map((place) => olderAnswered(place, 2)));
    const held = new Promise<void>((go) => { release = go; });
    let askedAfter = 0;
    const staged = async (route: Route): Promise<void> => {
      const url = new URL(route.request().url());
      if (url.searchParams.has("q")) return route.continue();
      if (url.searchParams.get("cursor") === STAGED_CURSOR) {
        askedAfter += 1;
        await held;
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: after, next_cursor: null, head: 0 }) });
      }
      const response = await route.fetch();
      const heras = objectOf(await response.json()), items: unknown = heras["items"];
      const headers = Object.fromEntries(Object.entries(response.headers()).filter(([name]) => !["content-length", "content-encoding"].includes(name.toLowerCase())));
      return route.fulfill({ status: response.status(), headers, body: JSON.stringify({ ...heras, items: [...(Array.isArray(items) ? items : []), last], next_cursor: STAGED_CURSOR }) });
    };
    await page.route("**/v1/history*", staged);

    // Read, and its rows: no log until he asks for it.
    await openHistory(page);
    const log = page.getByTestId("decision-log"), button = page.getByTestId("history-log"), recent = page.getByTestId("history-recent");
    await expect(page.getByTestId("history-row").first()).toBeVisible({ timeout: LIVE_WAIT_MS });
    await expect(log).toHaveCount(0);
    await expect(button).toHaveText("Decision log");
    await expect(button).toHaveAttribute("aria-pressed", "false");
    await button.click();
    await expect(log).toBeVisible();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(recent).toHaveAttribute("aria-pressed", "false");
    for (const rows of ["history-row", "history-day", "row-open", "history-action"]) await expect(page.getByTestId(rows), rows + " under the log").toHaveCount(0);

    // dev-approve's two lines are the log's newest: his own answer, and under it hera's approval, marked.
    const lines = log.getByTestId("decision-line");
    const mine = lines.filter({ has: page.locator(".decision-title").and(page.getByText(OWN, { exact: true })) });
    await expect.poll(async () => (await lines.locator(".decision-title").allTextContents()).slice(0, 2), "the log's two newest lines").toEqual([OWN, OWN]);
    const his = mine.nth(0), hers = mine.nth(1);
    for (const line of [his, hers]) {
      await expect(line.locator(".decision-time")).toHaveText(/^\d{2}:\d{2}$/);
      await expect(line.locator(".decision-ask")).toHaveText(PLAN);
    }
    await expect(his.locator(".decision-answer")).toHaveText("Approve");
    await expect(his.getByTestId("decision-auto"), "no mark on his own answer").toHaveCount(0);
    await expect(his).not.toHaveAttribute("data-auto", "true");
    await expect(hers).toHaveAttribute("data-auto", "true");
    await expect(hers.getByTestId("decision-auto")).toHaveText("auto");
    await expect(hers.getByTestId("decision-auto")).toBeVisible();
    await expect(hers.locator(".decision-answer"), "what a reader's software hears of her line").toHaveText("Auto-approved: Approve");
    expect(await log.getByTestId("decision-auto").count(), "the marks of the log, of " + String(await lines.count()) + " lines").toBeLessThan(await lines.count());

    // A line is one line, and nothing reaches past the window's edge: at the phone's width above all.
    const laid = await log.evaluate((root) => {
      const wide = document.documentElement.clientWidth;
      return { page: document.documentElement.scrollWidth - wide, lines: [...root.querySelectorAll('[data-testid="decision-line"]')].map((line) => {
        const box = line.getBoundingClientRect(), tops = [...line.children].filter((part) => !part.classList.contains("vh")).map((part) => part.getBoundingClientRect());
        // The parts stand in one row where each overlaps every other from top to bottom: the latest top lies above the earliest bottom.
        return { past: Math.max(0, ...tops.map((part) => part.right - wide), box.right - wide), tall: box.height,
          rows: Math.max(...tops.map((part) => part.top)) < Math.min(...tops.map((part) => part.bottom)) ? 1 : 2 };
      }) };
    });
    expect(laid.page, "the document is no wider than the window").toBeLessThanOrEqual(0);
    expect(laid.lines.filter((line) => line.past > 0.5 || line.tall > 40 || line.rows > 1), "the lines that reach past the window or stand taller than one line, of " + JSON.stringify(laid.lines)).toEqual([]);

    // The control for the page after stands under the log, and brings its lines.
    const more = page.getByTestId("history-more"), older = lines.filter({ has: page.locator(".decision-title").and(page.getByText("mail-dev", { exact: true })) });
    await expect(more).toBeVisible();
    await expect(older, "the one older item of the first page").toHaveCount(1);
    await more.scrollIntoViewIfNeeded();
    await expect.poll(() => askedAfter, "the page after is asked for by its control").toBeGreaterThan(0);
    release();
    await expect(older, "the lines of the page after").toHaveCount(4);
    await expect(more, "hera has no page after that").toHaveCount(0);

    // Nothing of the log takes a press, the focus or a key.
    expect(await log.locator('button, a, input, select, textarea, summary, [tabindex], [role], [contenteditable]').count(), "the log's controls").toBe(0);
    const here = page.url();
    await hers.scrollIntoViewIfNeeded();
    await hers.click();
    await hers.locator(".decision-answer").click();
    await expect(page.getByTestId("item")).toHaveCount(0);
    if (!phone) {
      for (const key of ["j", "k", "Enter", "o"]) await page.keyboard.press(key);
      await expect(page.getByTestId("item")).toHaveCount(0);
      // Tab from the log's own button goes on past the log: nothing in it is a stop.
      await button.focus();
      for (let stops = 0; stops < 3; stops += 1) {
        await page.keyboard.press("Tab");
        expect(await page.evaluate(() => (document.activeElement?.closest('[data-testid="decision-log"]') ?? null) !== null), "the focus is in the log after Tab " + String(stops + 1)).toBe(false);
      }
    }
    expect(page.url(), "no press and no key on the log went anywhere").toBe(here);
    await expect(log).toBeVisible();

    // Recently Answered and the log are never on together: each turns the other off. Recently Answered lists none of hera's approvals.
    await recent.click();
    await expect(log).toHaveCount(0);
    await expect(recent).toHaveAttribute("aria-pressed", "true");
    await expect(button).toHaveAttribute("aria-pressed", "false");
    const listed = page.getByTestId("history-row").filter({ has: page.getByTestId("history-row-title").and(page.getByText(OWN, { exact: true })) });
    await expect(listed.first()).toBeVisible();
    expect((await listed.getByTestId("history-reason").allTextContents()).filter((reason) => reason.startsWith("Auto-approved")), "hera's approvals under Recently Answered").toEqual([]);
    await button.click();
    await expect(log).toBeVisible();
    await expect(recent).toHaveAttribute("aria-pressed", "false");
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(hers.getByTestId("decision-auto"), "hera's line again, with Recently Answered off").toHaveText("auto");

    // He opens an item of the Inbox and comes back to Read: the log is on still, by no press.
    await toTheStream(page);
    const any = page.locator('[data-testid="row"][data-item]').first();
    await expect(any).toBeVisible({ timeout: LIVE_WAIT_MS });
    await any.getByTestId("row-open").click({ position: { x: 8, y: 8 } });
    await expect(page.getByTestId("item").or(page.getByTestId("chat"))).toBeVisible();
    await openHistory(page);
    await expect(log).toBeVisible();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("history-row")).toHaveCount(0);
    await expect.poll(async () => (await lines.locator(".decision-title").allTextContents()).slice(0, 2)).toEqual([OWN, OWN]);
    // And off again, for the cases that follow on this page's like: the log is the page's own, and goes with it.
    await button.click();
    await expect(log).toHaveCount(0);
    await expect(page.getByTestId("history-row").first()).toBeVisible();
  } finally {
    release();
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await ended(page);
  }
  await takeSettingsReports(guard, browserName, 3);
});

// When a log with no line says so (the browser run of 2026-12-06). `No decisions in what is read so far.` is the log's word over a Read that
// lists rows of which none left by an answer. It stood wherever Read listed no row at all, under the list's own word or in its place: for the
// moment a search is asked for, each time he typed one; under `Nothing found.`; and under `Hidden while this page is idle` once the page was
// put away. Every drawing of the page is read here from the log's turning on: through a search that finds nothing, a search that finds his
// answer, and the page put away and shown again, the words are never in the page. And they are said where they are true: a search whose one
// result is a notice he marked read, which is the test's own, joined to hera's answer on its way.
const NO_DECISIONS = "No decisions in what is read so far.";
const NONE_SEEN = "inboxE2eNoDecisionsSeen";
const SEARCHES = "**/v1/history?q=*";

test("aDecisionLogWithNoLineSaysSoOnlyOverRowsOfWhichNoneWasAnswered", async ({ fresh, guard, browserName }) => {
  test.setTimeout(OWN_TEST_MS);
  const page = await atTheStream(fresh);
  try {
    // His own answer, so that the log has a line.
    ownCall();
    const row = ownRows(page);
    await expect(row, "hera reads the call, and its item is a row").toHaveCount(1, { timeout: OWN_WAIT_MS });
    await page.waitForTimeout(ROW_RESTS_MS);
    await row.hover();
    await rowButton(row, "answer:1").click();
    await expect(page.getByTestId("strip-line")).toHaveText("\u2713 Recorded", { timeout: RECORDED_WAIT_MS });
    await openHistory(page);
    const log = page.getByTestId("decision-log"), none = page.getByTestId("decision-none"), field = page.getByTestId("history-search");
    const titles = log.getByTestId("decision-line").locator(".decision-title");
    await page.getByTestId("history-log").click();
    await expect(titles.first()).toHaveText(OWN);
    await expect(none).toHaveCount(0);

    // From now on each drawing is read: every time the words stood in the page, with what the list said beside them.
    await page.evaluate(({ name, words }) => {
      const seen: string[] = [];
      Reflect.set(window, name, seen);
      const text = (id: string): string => document.querySelector('[data-testid="' + id + '"]')?.textContent ?? "";
      const look = (): void => {
        if (text("decision-none") !== words) return;
        const beside = "beside [" + text("history-nothing") + "] [" + text("history-line") + "]";
        if (seen.at(-1) !== beside) seen.push(beside);
      };
      new MutationObserver(look).observe(document.body, { subtree: true, childList: true, characterData: true });
      look();
    }, { name: NONE_SEEN, words: NO_DECISIONS });
    const everSaid = (): Promise<string[]> => page.evaluate((name) => [...(Reflect.get(window, name) as string[])], NONE_SEEN);

    // A search that finds nothing says so, once: the list's own word.
    await field.fill("zzzz no such word in any item");
    await expect(page.getByTestId("history-nothing")).toHaveText("Nothing found.", { timeout: LIVE_WAIT_MS });
    await expect(none).toHaveCount(0);
    // A search that finds his answer: its line, and nothing said on the way to it.
    await field.fill(OWN);
    await expect(titles.first()).toHaveText(OWN, { timeout: LIVE_WAIT_MS });
    await expect(page.getByTestId("history-nothing")).toHaveCount(0);
    await field.fill("");
    await expect(titles.first()).toHaveText(OWN, { timeout: LIVE_WAIT_MS });
    // The page put away: what it read is gone, and the list says why. Shown again, the log has its lines.
    await setVisibility(page, "hidden");
    await expect(page.getByTestId("history-line")).toHaveText("Hidden while this page is idle");
    await expect(log.getByTestId("decision-line")).toHaveCount(0);
    await expect(none).toHaveCount(0);
    await setVisibility(page, "visible");
    await expect(titles.first()).toHaveText(OWN, { timeout: LIVE_WAIT_MS });
    expect(await everSaid(), "each time the log said that it holds no decision").toEqual([]);

    // And where it is true: a search whose one result is a notice he marked read.
    const sample = objectOf(JSON.parse(fixture("history-read")));
    const number = (OLDER_FROM + 0x100).toString(16);
    const read = { ...sample, id: "page:" + number.padStart(32, "0"), tag: number.padStart(16, "0"), native: { ...objectOf(sample["native"]), dedupe_key: number.padStart(64, "0") } };
    const joined = { ...read, display_digest: await digestOf({ item: read }) };
    const unjoin = await alter(page, SEARCHES, (answer) => ({ ...objectOf(answer), items: [joined] }));
    await field.fill("zzzz a notice of the test");
    await expect(none).toHaveText(NO_DECISIONS, { timeout: LIVE_WAIT_MS });
    await expect(page.getByTestId("history-nothing")).toHaveCount(0);
    expect(await everSaid(), "said once, beside no word of the list's").toEqual(["beside [] []"]);
    // The rows of that search, with the log off: the one notice.
    await page.getByTestId("history-log").click();
    await expect(page.getByTestId("history-row")).toHaveCount(1);
    await unjoin();
    await field.fill("");
    await expect(page.getByTestId("history-row").first()).toBeVisible({ timeout: LIVE_WAIT_MS });
  } finally {
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await ended(page);
  }
  // The browser's own lines for the calls that were cut as the page was put away.
  takeCutLines(guard);
  await takeSettingsReports(guard, browserName, 1);
});

// The rows that come as the log is turned off (J139; the browser run of 2026-12-06). They come by his own press on the log's button, and take
// no press for their settle time: a row's Mark unread is drawn as ready and waits, a press on it at once and one 150 ms on read `Not taken. Press
// again.` and send nothing, and past the settle time it is his to press. Until that day the screen told the rows' record of Read's rows as drawn
// all the while the log stood in their place, so each kept the time it had come at and took a press in the drawing that brought it back. The row
// is a notice he marked read, the test's own, joined to hera's page on its way: she holds none such, and nothing is sent for it. The page's clock
// is stopped from before the press that turns the log off, so that each press falls where it is meant to.
test("theRowsThatComeAsTheDecisionLogIsTurnedOffTakeNoPressForTheirSettleTime", async ({ fresh }, info) => {
  test.setTimeout(OWN_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  await fresh.clock.install();
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("auto"));
  await openStream(page);
  const sample = objectOf(JSON.parse(fixture("history-read")));
  const number = (OLDER_FROM + 0x200).toString(16);
  const read = { ...sample, id: "page:" + number.padStart(32, "0"), tag: number.padStart(16, "0"), native: { ...objectOf(sample["native"]), dedupe_key: number.padStart(64, "0") },
    reason: { ...objectOf(sample["reason"]), at: new Date(Date.now() - 60_000).toISOString() } };
  const joined = { ...read, display_digest: await digestOf({ item: read }) };
  await page.route((url) => url.pathname === "/v1/history" && !url.searchParams.has("q"), async (route) => {
    const response = await route.fetch();
    const heras = objectOf(await response.json()), items: unknown = heras["items"];
    const headers = Object.fromEntries(Object.entries(response.headers()).filter(([name]) => !["content-length", "content-encoding"].includes(name.toLowerCase())));
    await route.fulfill({ status: response.status(), headers, body: JSON.stringify({ ...heras, items: [joined, ...(Array.isArray(items) ? items : [])] }) });
  });
  const press = async (at: { x: number; y: number }): Promise<void> => {
    if (phone) return page.touchscreen.tap(at.x, at.y);
    await page.mouse.move(at.x, at.y, { steps: 2 });
    await page.mouse.down();
    await page.mouse.up();
  };
  const middle = async (of: Locator): Promise<{ x: number; y: number }> => {
    const box = await of.boundingBox();
    if (box === null) throw new Error("a control whose middle is asked for is not drawn");
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  try {
    await openHistory(page);
    const row = page.locator('[data-testid="history-row"][data-item="' + read.id + '"]'), unread = row.getByTestId("history-action");
    const button = page.getByTestId("history-log"), log = page.getByTestId("decision-log"), notice = page.getByTestId("stream-line");
    await expect(unread, "the notice's Mark unread, his to press").toBeEnabled({ timeout: LIVE_WAIT_MS });
    await expect(unread).toHaveText("Mark unread");
    await button.click();
    await expect(log).toBeVisible();
    await expect(page.getByTestId("history-row")).toHaveCount(0);
    // The log stands a while, by the page's clock, which is the test's from here.
    await page.clock.pauseAt(Math.max(Date.now(), await page.evaluate(() => Date.now())) + 1_000);
    await page.clock.runFor(5_000);
    const wrote = seen.paths("POST").length;
    // He turns the log off, and no time passes: the rows are drawn, and Mark unread waits, drawn as ready.
    await press(await middle(button));
    await expect(log).toHaveCount(0);
    await expect(row).toHaveCount(1);
    const waits = (): Promise<(boolean | string | null)[]> => unread.evaluate((control) => [(control as HTMLButtonElement).disabled, control.getAttribute("data-settling")]);
    expect(await waits(), "Mark unread at the drawing that brought its row").toEqual([true, "true"]);
    // A press on it at once, and another 150 ms on: told so, and nothing is sent.
    const aimed = await middle(unread);
    await press(aimed);
    await expect(notice).toHaveText("Not taken. Press again.");
    await page.clock.runFor(150);
    await press(aimed);
    await expect(notice).toHaveText("Not taken. Press again.");
    expect(await waits(), "150 ms on").toEqual([true, "true"]);
    expect(seen.paths("POST").slice(wrote), "the presses wrote nothing").toEqual([]);
    // Its settle time over: it is his to press.
    await page.clock.runFor(300);
    await expect.poll(waits, "past the settle time").toEqual([false, null]);
  } finally {
    await page.clock.resume();
    await page.unrouteAll({ behavior: "ignoreErrors" });
  }
});

// hera's own approvals made plain (John's word of 2026-12-06: "When I looked at it, I didn't see any 'auto-accept' entries. Can you make those
// more visible? And have there been any?"). With an approval of hera's and an answer of his in the log, its head counts her approvals among the
// answers it lists, in the attention's colour and heavier, as the log's first line; it goes with the log under Recently Answered and is the same
// when the log is back; and over a search whose one result is an answer of his own it says that there is none, of one answer, quietly. Her line
// has its mark first after the time, solid, and a tint with a bar at its start; it is one line still, inside the window; and no other line is
// set in or moved by it: every line begins at the same place, and every time and every unmarked title at its own. In the light scheme and in
// the dark, the mark's word against its fill and every word of her line against the line's tint meet the floor of a text, and the mark's fill
// stands off the tint as a boundary does. And the tint is the line's own: a pointer over it changes nothing. The line's two quiet words, its
// time and its question, were the muted colour on the tint, which in the dark scheme is 4.3 to 1 where a text needs 4.5 (the browser run of
// 2026-12-06): on her line they are the text's own colour, and on his lines the muted one as before.
const TEXT_FLOOR = 4.5, BOUNDARY_FLOOR = 3;

test("theLogsHeadCountsHerasApprovalsAndHerLineIsPlainInTheLightSchemeAndInTheDark", async ({ fresh, guard, browserName }, info) => {
  test.setTimeout(OWN_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const page = await atTheStream(fresh);
  try {
    // Ticked: hera approves the first by herself. Unticked: the second is his, and he approves it.
    await setTo(page, true);
    ownCall();
    await expect.poll(() => paneText(OWN), { message: "hera approves the first in the pane", timeout: OWN_WAIT_MS }).toContain(APPROVED);
    await setTo(page, false);
    ownCall();
    const row = ownRows(page);
    await expect(row, "hera reads the second call, and its item is a row").toHaveCount(1, { timeout: OWN_WAIT_MS });
    await page.waitForTimeout(ROW_RESTS_MS);
    await row.hover();
    await rowButton(row, "answer:1").click();
    await expect(page.getByTestId("strip-line")).toHaveText("\u2713 Recorded", { timeout: RECORDED_WAIT_MS });

    await openHistory(page);
    const log = page.getByTestId("decision-log"), button = page.getByTestId("history-log"), recent = page.getByTestId("history-recent"), head = page.getByTestId("decision-count");
    const lines = log.getByTestId("decision-line"), marks = log.getByTestId("decision-auto");
    // A mark, as a line holds one: for the lines that have it, and those that have none.
    const aMark = page.getByTestId("decision-auto");
    await expect(head, "no head while the rows stand").toHaveCount(0);
    await button.click();
    await expect.poll(async () => (await lines.locator(".decision-title").allTextContents()).slice(0, 2), "the log's two newest lines").toEqual([OWN, OWN]);

    // The head: her approvals among the answers the log lists, the log's first line, in the attention's colour and heavier.
    const counted = async (): Promise<string> => decisionSummary(await marks.count(), await lines.count());
    expect(await marks.count(), "the fixture's log holds an approval of hera's").toBeGreaterThan(0);
    expect(await lines.count()).toBeGreaterThan(await marks.count());
    // The log reads on after its first lines: its count is taken once it has stood for half a second (on a busy machine it stood at two lines, then at nine).
    let said = "";
    await expect.poll(async () => {
      const was = said;
      await page.waitForTimeout(500);
      said = await counted();
      return said !== "" && said === was;
    }, { message: "the log has read all it reads by itself", timeout: LIVE_WAIT_MS }).toBe(true);
    expect(said).toMatch(/^[1-9]\d* auto-approved among the \d+ answers read so far$/);
    await expect(head).toHaveText(said);
    await expect(head).toHaveAttribute("data-auto", "true");
    expect(await head.evaluate((line) => line.parentElement?.firstElementChild === line && line.parentElement.getAttribute("data-testid") === "decision-log"), "the head is the log's first line").toBe(true);
    expect(await head.evaluate((line) => [getComputedStyle(line).color, getComputedStyle(line).fontWeight])).toEqual([await page.evaluate(tokenColour, "--attention"), "600"]);
    // Under Recently Answered the log is off, and its head with it; back, the head says what it said.
    await recent.click();
    await expect(log).toHaveCount(0);
    await expect(head).toHaveCount(0);
    await button.click();
    await expect(head).toHaveText(said);
    await expect(head).toHaveAttribute("data-auto", "true");

    // Her line: the mark first after the time, visible; one line, inside the window; and no line set in or moved by it.
    const hers = lines.filter({ has: aMark }).first();
    await hers.scrollIntoViewIfNeeded();
    await expect(hers.getByTestId("decision-auto")).toBeVisible();
    await expect(hers.getByTestId("decision-auto")).toHaveText("auto");
    const laid = await log.evaluate((root) => {
      const wide = document.documentElement.clientWidth;
      return { page: document.documentElement.scrollWidth - wide, lines: [...root.querySelectorAll('[data-testid="decision-line"]')].map((line) => {
        const part = (name: string): DOMRect | null => line.querySelector(name)?.getBoundingClientRect() ?? null;
        const parts = [...line.children].filter((one) => !one.classList.contains("vh")).map((one) => one.getBoundingClientRect()).filter((box) => box.width > 0);
        const box = line.getBoundingClientRect(), time = part(".decision-time"), mark = part('[data-testid="decision-auto"]'), title = part(".decision-title");
        return { marked: mark !== null, left: box.left, wide: box.width, tall: box.height, past: Math.max(0, ...parts.map((one) => one.right - wide), box.right - wide),
          rows: Math.max(...parts.map((one) => one.top)) < Math.min(...parts.map((one) => one.bottom)) ? 1 : 2,
          time: time?.left ?? -1, timeEnd: time?.right ?? -1, mark: mark === null ? null : [mark.left, mark.right, mark.width], title: title?.left ?? -1 };
      }) };
    });
    const says = "of " + JSON.stringify(laid.lines);
    expect(laid.page, "the document is no wider than the window").toBeLessThanOrEqual(0);
    expect(laid.lines.filter((line) => line.past > 0.5 || line.tall > 40 || line.rows > 1), "the lines that reach past the window or are more than one line, " + says).toEqual([]);
    const marked = laid.lines.filter((line) => line.marked), plain = laid.lines.filter((line) => !line.marked);
    expect([marked.length, plain.length].every((n) => n > 0)).toBe(true);
    for (const line of marked) {
      const [from = 0, to = 0, width = 0] = line.mark ?? [];
      expect([from >= line.timeEnd, to <= line.title, width > 8], "the mark stands between the time and the title, " + says).toEqual([true, true, true]);
    }
    const spread = (values: number[]): number => Math.max(...values) - Math.min(...values);
    expect([spread(laid.lines.map((line) => line.left)), spread(laid.lines.map((line) => line.wide)), spread(laid.lines.map((line) => line.time)), spread(plain.map((line) => line.title - line.timeEnd))]
      .map((px) => px <= 0.5), "every line begins at one place and is as wide; every time at one place; every unmarked title as far from its time, " + says).toEqual([true, true, true, true]);

    // In the light scheme and in the dark: the mark's word on its fill, each word of her line on the line's tint, and the fill off the tint.
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      const mark = await hers.getByTestId("decision-auto").evaluate(coloursOf);
      const [attention, surface] = [await page.evaluate(tokenColour, "--attention"), await page.evaluate(tokenColour, "--surface")];
      expect([mark.background, mark.colour], colorScheme + ": the mark is solid, the surface's colour on the attention's").toEqual([attention, surface]);
      expect(await ratioOf(page, mark.colour, mark.background), colorScheme + ": the mark's word, " + mark.colour + " on " + mark.background).toBeGreaterThanOrEqual(TEXT_FLOOR);
      const tint = await hers.evaluate((line) => getComputedStyle(line).backgroundColor);
      expect(tint, colorScheme + ": her line has a tint of its own").not.toBe((await lines.filter({ hasNot: aMark }).first().evaluate(coloursOf)).background);
      for (const part of [".decision-time", ".decision-title", ".decision-ask", ".decision-answer"]) {
        const read = await hers.locator(part).evaluate(coloursOf);
        expect(read.background, colorScheme + ": " + part + " is drawn on the line's tint").toBe(tint);
        expect(await ratioOf(page, read.colour, read.background), colorScheme + ": " + part + ", " + read.colour + " on " + read.background).toBeGreaterThanOrEqual(TEXT_FLOOR);
      }
      expect(await ratioOf(page, mark.background, tint), colorScheme + ": the mark's fill " + mark.background + " off the tint " + tint).toBeGreaterThanOrEqual(BOUNDARY_FLOOR);
      // The quiet words: the text's own colour on her line, and the muted one on his, each over the floor on its own ground.
      const [text, muted] = [await page.evaluate(tokenColour, "--text"), await page.evaluate(tokenColour, "--text-muted")];
      for (const part of [".decision-time", ".decision-ask"]) {
        const quiet = await lines.filter({ hasNot: aMark }).first().locator(part).evaluate(coloursOf);
        expect([(await hers.locator(part).evaluate(coloursOf)).colour, quiet.colour], colorScheme + ": " + part + " on her line and on his").toEqual([text, muted]);
        expect(await ratioOf(page, quiet.colour, quiet.background), colorScheme + ": " + part + " of his line, " + quiet.colour + " on " + quiet.background).toBeGreaterThanOrEqual(TEXT_FLOOR);
      }
      const count = await head.evaluate(coloursOf);
      expect(await ratioOf(page, count.colour, count.background), colorScheme + ": the head, " + count.colour + " on " + count.background).toBeGreaterThanOrEqual(TEXT_FLOOR);
      // The tint is the line's own: a pointer over it, and one over a line of his, change neither.
      if (!phone) {
        const his = lines.filter({ hasNot: aMark }).first(), before = await his.evaluate((line) => getComputedStyle(line).backgroundColor);
        await his.hover();
        await hers.hover();
        expect([await hers.evaluate((line) => getComputedStyle(line).backgroundColor), await his.evaluate((line) => getComputedStyle(line).backgroundColor)], colorScheme + ": under a pointer").toEqual([tint, before]);
        await button.hover();
      }
    }
    await page.emulateMedia({ colorScheme: null });

    // Over a search whose one result is an answer of his own, the test's: none, of one answer, quietly.
    const sample = objectOf(JSON.parse(fixture("answered")));
    const number = (OLDER_FROM + 0x300).toString(16);
    const item = { ...sample, id: "qna:" + number.padStart(12, "0"), tag: number.padStart(16, "0") };
    const one = { ...item, display_digest: await digestOf({ item }) };
    const unjoin = await alter(page, SEARCHES, (answer) => ({ ...objectOf(answer), items: [one] }));
    await page.getByTestId("history-search").fill("zzzz an answer of the test");
    await expect(head).toHaveText("No auto-approvals among the 1 answer read so far", { timeout: LIVE_WAIT_MS });
    await expect(head).not.toHaveAttribute("data-auto", "true");
    await expect(marks).toHaveCount(0);
    expect(await head.evaluate((line) => [getComputedStyle(line).color, getComputedStyle(line).fontWeight])).toEqual([await page.evaluate(tokenColour, "--text-muted"), "400"]);
    await unjoin();
    await page.getByTestId("history-search").fill("");
    await expect(head).toHaveText(said, { timeout: LIVE_WAIT_MS });
    await button.click();
    await expect(log).toHaveCount(0);
  } finally {
    await page.emulateMedia({ colorScheme: null });
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await ended(page);
  }
  await takeSettingsReports(guard, browserName, 3);
});
