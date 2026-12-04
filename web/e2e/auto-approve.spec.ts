// hera's Auto-approve in Settings, in a browser (John's word of 2026-12-03:
// "a global checkbox labelled 'Auto-approve'"), in both engines: the box as
// hera has it, a tick that asks her and turns when she has answered, the
// same tick seen by a page of a second device, her refusal said beside the
// box, and the box with hera out of reach. And that nothing under the block
// moves through any of it: the place of the control under it is read before
// and after each step.
//
// The setting is the gateway's, and her side of it is faked between the
// pages and the development gateway (support/autoApprove.ts), which the
// cases therefore ask nothing of it: they hold whether she has the setting
// or not. Each test pairs a device of its own, since what a page heard of
// the setting is kept with its profile; the second device is the worker's.
//
// Settings draws one select, and WebKit reports each select it draws
// (support/appPage.ts, takeSettingsReports): every test counts its drawings
// of Settings and takes exactly those reports. Nothing is typed into any
// pane, and nothing of the fleet is changed.
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { expect, pairIn, takeLines, test } from "./fixtures";
import { openSettings, syncNow, takeSettingsReports } from "./support/appPage";
import { BAD_REQUEST_LINE, fakeSettings, MALFORMED } from "./support/autoApprove";
import type { FakeSettings } from "./support/autoApprove";
import { uniqueName } from "./support/gateway";
import { goOffline, goOnline, live, openStream, takeCutLines, WRITE_ID } from "./support/page";

// The block's own words (src/core/lines.ts).
const LABEL = "Auto-approve";
const SAYS = "Approves by itself a session's question that only asks for approval: two options, one of them a yes. Never a protected one. Each is listed under Read.";
// How long a test looks for a request that must not have gone.
const NOTHING_SENT_MS = 1_500;
// How far two measures of one place may differ, in CSS pixels.
const SAME_PX = 0.5;

const block = (page: Page): Locator => page.getByTestId("auto-approve");
const box = (page: Page): Locator => page.getByTestId("auto-approve-toggle");
const line = (page: Page): Locator => page.getByTestId("auto-approve-line");

// A device of the test's own, paired in `fresh` under hera's faked settings, at Settings, live: its page.
async function atSettings(fresh: BrowserContext, hera: FakeSettings): Promise<Page> {
  const { page, deviceId } = await pairIn(fresh, uniqueName("auto"));
  await hera.on(fresh, deviceId);
  await openStream(page);
  await openSettings(page);
  await live(page);
  return page;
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

test("theBoxIsNamedAndSaysWhatItDoesAndATickAsksHeraAndTurnsWhenSheAnswers", async ({ fresh, guard, browserName }) => {
  const hera = fakeSettings();
  const page = await atSettings(fresh, hera);
  // One checkbox, named as he named it, with its line; as hera has it, off, and his to press. Its own read was made when Settings showed.
  await expect(block(page).locator("label")).toHaveText(LABEL);
  await expect(page.getByTestId("auto-approve-says")).toHaveText(SAYS);
  await expect(box(page)).toBeEnabled();
  await expect(box(page)).not.toBeChecked();
  await expect(line(page)).toHaveCount(0);
  await expect.poll(() => hera.reads(), "her settings are read when Settings shows").toBeGreaterThanOrEqual(1);
  const before = await places(page);

  // A tick: one write, of `enabled` and an id of its own, and the box is ticked once she has answered.
  await box(page).click();
  await expect(box(page)).toBeChecked();
  await expect(box(page)).toBeEnabled();
  expect(hera.writes()).toEqual([{ enabled: true, write_id: expect.stringMatching(WRITE_ID) }]);
  expect(hera.held().enabled).toBe(true);
  expectStill(await places(page), before, "after the tick");

  // And off again: a second write under another id.
  await box(page).click();
  await expect(box(page)).not.toBeChecked();
  const sent = hera.writes().map((body) => body as { enabled: boolean; write_id: string });
  expect([sent.map((body) => body.enabled), new Set(sent.map((body) => body.write_id)).size, hera.held().enabled]).toEqual([[true, false], 2, false]);
  expectStill(await places(page), before, "after the second press");
  await takeSettingsReports(guard, browserName, 1);
});

test("aTickOnOnePageIsSeenOnAPageOfASecondDevice", async ({ fresh, profile, guard, browserName }) => {
  const hera = fakeSettings();
  const first = await atSettings(fresh, hera);
  await hera.on(profile.context, profile.deviceId);
  const second = await profile.context.newPage();
  try {
    await openStream(second);
    await openSettings(second);
    await expect(box(second)).toBeEnabled();
    await expect(box(second)).not.toBeChecked();
    const before = await places(second);

    await box(first).click();
    await expect(box(first)).toBeChecked();
    // hera's next word to the second device, a sync here and a `health` frame of its stream in the field, turns its box, with nothing pressed there.
    await syncNow(second);
    await expect(box(second)).toBeChecked();
    await expect(box(second)).toBeEnabled();
    expectStill(await places(second), before, "on the second device, after hera said the change");
    expect(hera.writes()).toHaveLength(1);

    // A page of the second device that comes to Settings afterwards reads it ticked from its first drawing of the box as hers.
    const third = await profile.context.newPage();
    try {
      await openStream(third);
      await openSettings(third);
      await expect(box(third)).toBeChecked();
    } finally {
      await third.close();
    }
    // Turned off from the second device, and the first follows.
    await box(second).click();
    await expect(box(second)).not.toBeChecked();
    await syncNow(first);
    await expect(box(first)).not.toBeChecked();
    expect([hera.held().enabled, hera.held().changed_by]).toEqual([false, profile.deviceId]);
  } finally {
    await second.close();
  }
  await takeSettingsReports(guard, browserName, 3);
});

test("herRefusalIsSaidBesideTheBoxWhichStaysAsSheHasItAndNothingMoves", async ({ fresh, guard, browserName }) => {
  const hera = fakeSettings();
  const page = await atSettings(fresh, hera);
  await expect(box(page)).toBeEnabled();
  const before = await places(page);
  hera.refuseNext();
  await box(page).click();
  await expect(line(page)).toHaveText(MALFORMED);
  await expect(line(page)).toHaveAttribute("data-tone", "attention");
  await expect(box(page)).not.toBeChecked();
  await expect(box(page)).toBeEnabled();
  expect(hera.held().enabled).toBe(false);
  expectStill(await places(page), before, "under hera's refusal");
  expect(takeLines(guard, BAD_REQUEST_LINE), "the browser's line for the staged refusal").toBe(1);
  // The next press begins with no line, and is taken.
  await box(page).click();
  await expect(box(page)).toBeChecked();
  await expect(line(page)).toHaveCount(0);
  expectStill(await places(page), before, "once the line has gone");
  await takeSettingsReports(guard, browserName, 1);
});

test("withHeraOutOfReachTheBoxSaysWhyAndTakesNoPress", async ({ fresh, guard, browserName }) => {
  const hera = fakeSettings();
  const page = await atSettings(fresh, hera);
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
    expect(hera.writes()).toHaveLength(1);
  } finally {
    await goOnline(page);
  }
  await expect(box(page)).toBeEnabled();
  await expect(box(page)).toBeChecked();
  await expect(line(page)).toHaveCount(0);
  expectStill(await places(page), before, "once hera is heard again");
  // The browser's own lines for the calls that were cut while she was out of reach.
  takeCutLines(guard);
  await takeSettingsReports(guard, browserName, 1);
});
