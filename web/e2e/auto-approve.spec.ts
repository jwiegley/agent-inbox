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
// of Settings and takes exactly those reports. Nothing is typed into any
// pane, and nothing of the fleet is changed: no question of the fixture
// fleet's is one that Auto-approve takes, since each is a router's card and
// none a session's own call (gateway/README.md, "In development").
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { expect, pairIn, takeLines, test } from "./fixtures";
import { openSettings, takeSettingsReports } from "./support/appPage";
import { uniqueName } from "./support/gateway";
import { goOffline, goOnline, live, member, openStream, takeCutLines, watch, WRITE_ID } from "./support/page";
import type { Watched } from "./support/page";

// The block's own words (src/core/lines.ts).
const LABEL = "Auto-approve";
const SAYS = "Approves a session's plain approve-or-decline questions for you. Protected ones still come to you, and each approval is listed under Read.";
// The setting's two calls (C3.9).
const SET = "/v1/settings/auto-approve", SETTINGS = "/v1/settings";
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

// A device of the test's own, paired in `fresh`, at Settings, live, its box as hera has it, off: its page and its id.
async function atSettings(fresh: BrowserContext): Promise<{ page: Page; deviceId: string }> {
  const { page, deviceId } = await pairIn(fresh, uniqueName("auto"));
  await openStream(page);
  await openSettings(page);
  await live(page);
  await expect(box(page)).toBeEnabled();
  await expect(box(page), "the run's gateway has Auto-approve off between tests").not.toBeChecked();
  return { page, deviceId };
}

// The setting is put back off through `page`, where it reads on and the box can be pressed, so that the next test finds it as this one did.
async function leftOff(page: Page): Promise<void> {
  if (page.isClosed() || await box(page).count() === 0 || !(await box(page).isChecked()) || !(await box(page).isEnabled())) return;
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
    await expect(block(page).locator("label")).toHaveText(LABEL);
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
