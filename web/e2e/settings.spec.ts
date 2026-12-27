// Settings end to end (S5.6, S6.6; the design, section 8, 5.3, 5.4, 9.1 and
// 10.2; the look-and-feel addendum, 2.2 and section 8), against the fixture
// fleet, in both engines: the hold, as the next answer's body carries it,
// alone, doubled and at none; the device list, read-only; the full swipe's
// choice, kept; the storage line; the quick replies' editor, whose list is
// the store's; the Why link's question (J200), kept as he leaves its field,
// with its way back to the build's own; a theme chosen in one tab and taken by the other at once; the
// Home Assistant path, shown as hera serves it and offered nowhere; the
// install hint; the notifications' block, which offers only what the
// browser can do (J238); the time log's file, made in the page; the undo strip, no
// step of which moves a control of Settings under the finger; and, on a
// phone, the freshness line as its words grow past one line and a failed
// pairing's line, neither of which moves one (W7's Task 17).
//
// A test that changes a setting pairs a device of its own: the settings
// are a profile's, and the worker's one profile is every later spec's, whose
// swipes and holds stand on the settings John has not changed. A test that
// only reads uses the worker's.
//
// Settings draws one select, the full swipe's, and WebKit reports each
// select it draws (support/appPage.ts, takeSettingsReports): every test
// counts its drawings of Settings and takes exactly those reports.
//
// What the file types and leaves, in a project. Typed operations: one, the
// hold's third answer, to a poll declared for dev-prose, with `> Keep` typed
// into dev-prose's pane once; two answers before it are undone inside their
// holds, and type nothing. One notice of dev-limited's is raised and ended,
// and in the two projects of the strip's test one more, marked read and
// undone inside its hold.
// It leaves no declared question standing, no hold on dev-limited, no device
// of its own active, and the worker's profile with the settings it had.
import { readFileSync } from "node:fs";
import type { BrowserContext, Page } from "@playwright/test";
import { expect, LIVE_WAIT_MS, paced, pairIn, test } from "./fixtures";
import {
  declaredPoll, HEX64, keepRecorded, LIMITED, markWindow, noNotice, noticeRow, openSettings, PROSE, raiseNotice, sameWindow, STORAGE_LINES, SYNCS, takeSettingsReports,
  toTheStream,
} from "./support/appPage";
import { objectOf } from "./support/digest";
import { readEnv } from "./support/env";
import { typedIn } from "./support/fleet";
import { uniqueName } from "./support/gateway";
import { ACT_WAIT_MS, alter, backToTheStream, dump, live, member, open, openStream, option, ROW_WAIT_MS, rowOf, setVisibility, watch, WRITE_WAIT_MS } from "./support/page";
import type { Watched } from "./support/page";
import { movedSince, outsideTheWindow, SCANNER_SILENT, standsAtRest, unheardFreshness } from "./support/parity";

// The lines of the client that the screen reads (C11; the design, 5.4 and 9.1); the storage's two are support/appPage.ts's.
const INSTALL_HINT = "Install: Add to Home Screen, Add to Dock, or the browser's Install";
const THIS_DEVICE = "this device";
const TOO_LONG = "Not added: at most 40 characters, this one has 41.";
const MARKED_READ = "Marked read \u00B7 " + LIMITED;
// The count of the quick replies against the 12 the list holds (C11.12).
function countOf(n: number): string {
  return String(n) + " of 12";
}

// The quick replies the editor's test types, and a reply of one character more than a reply may have.
const FIRST_REPLY = "Looks good", SECOND_REPLY = "Try again", EDITED_REPLY = "Try once more";
const ONE_TOO_MANY = "x".repeat(41);
// The Why link's question (J200): the build's own, in John's words, and two of the test's, the first of two lines.
const WHY_DEFAULT = "Why are you blocked, or paused? What is needed and how can I help you to continue?";
const WHY_OWN = "What stops you?\nAnd what do you need of me?", WHY_HALF = "Half a question";
// The controls under the Why question's field whose place its test reads, each by its test id.
const UNDER_WHY: readonly string[] = ["why-default", "hold", "double-hold", "full-swipe", "open-palette"];
// The device name that the altered sync gives the Home Assistant path.
const PHONE = "Phone Safari";
// The time log's file, and the twelve keys of each of its records (S6.12; src/core/store/timing.ts).
const TIME_LOG = "agent-inbox-times.json";
const RECORD_KEYS: readonly string[] = [
  "item_id", "kind", "source", "risk", "opened_at", "active_ms", "max_scroll_percent", "outcome", "key", "path", "full_swipe", "corrected",
];

// The database of the client's settings: the store and the key of its one record (src/core/store/settings.ts).
const SETTINGS_STORE = "settings", SETTINGS_KEY = "settings";
// The page's stream.
const STREAM = (url: URL): boolean => url.pathname === "/v1/stream";

// How long the second tab has to take a theme chosen in the first (the design, 7.8: at once, by the channel's message).
const THEME_TOLD_MS = 2_000;
// How long the test looks for a write that must not have been made.
const NOTHING_WRITTEN_MS = 1_500;
// How long Settings is left alone before the export is pressed, so that whatever its showing asks of hera has been asked.
const SHOWN_QUIET_MS = 1_500;
// A test that pairs a browser, waits for the fleet and ends once a pane holds its answer.
const SETTINGS_TEST_MS = 300_000;
// The hold of the strip's test, as its mark carries it: 5 s, doubled.
const HELD_MS = 10_000;
// The two projects of the strip's test, one engine in each layout: Settings in the detail beside a list, and in the one pane.
const STRIP_PROJECTS: readonly string[] = ["chromium-desktop", "webkit-phone"];
// The two controls of Settings whose place the strip's test reads, each by its test id: Command palette, of the foot
// (Key map until 2026-12-04, which a phone's Settings draws no more), and the Remove of the first quick reply, which
// writes at once and has no undo.
const STOOD: readonly string[] = ["open-palette", "reply-remove"];
// How far a control may stand from where it stood and still count as not moved, in CSS pixels.
const STILL_PX = 0.5;
// Every control that Settings draws.
const CONTROLS = '[data-testid="settings"] button, [data-testid="settings"] input, [data-testid="settings"] select, [data-testid="settings"] textarea';
// The scroller of the frame's own detail pane, in which Settings stands.
const DETAIL_SCROLLER = '[data-testid="detail"] > .scroll';
// The line of a link that is no pairing link, opened in a paired page (C11.7).
const NOT_A_PAIRING_LINK = "Not a pairing link.";

// The record of John's settings as the page's store keeps it now; undefined where it keeps none.
async function keptSettings(page: Page): Promise<unknown> {
  const records: unknown = member(member(JSON.parse(await dump(page)), "stores"), SETTINGS_STORE);
  if (!Array.isArray(records)) throw new Error("the dump names no store " + SETTINGS_STORE);
  return member(records.find((record: unknown) => member(record, "key") === SETTINGS_KEY), "value");
}

// The quick replies of that record.
async function keptReplies(page: Page): Promise<unknown> {
  return member(await keptSettings(page), "quick_replies");
}

// The texts that the editor's rows hold now, in their order.
function shownReplies(page: Page): Promise<string[]> {
  return page.getByTestId("reply-field").evaluateAll((fields) => fields.map((field) => (field instanceof HTMLInputElement ? field.value : "")));
}

// A device of the test's own, paired under a name of its own, whose page stands on Health, live: its page, what its context asks and is answered, and its id.
async function ownDevice(fresh: BrowserContext, prefix: string): Promise<{ page: Page; seen: Watched; deviceId: string }> {
  const seen = watch(fresh);
  const { page, deviceId } = await pairIn(fresh, uniqueName(prefix));
  page.setDefaultTimeout(ACT_WAIT_MS);
  return { page, seen, deviceId };
}

// The page, which stands on Settings, loaded again, one load of the many a spec makes in a row: Settings is drawn anew, of what the store keeps, and the page is live.
async function loadedAnew(page: Page): Promise<void> {
  await paced(page);
  await page.reload();
  await expect(page.getByTestId("settings")).toBeVisible({ timeout: LIVE_WAIT_MS });
  await live(page);
}

// The answer of the newest `GET /v1/sync` that the context was served, once one was.
async function lastSync(seen: Watched): Promise<unknown> {
  await expect.poll(() => seen.responses("GET", "/v1/sync").filter((answer) => answer.status === 200).length, { message: "the page's sync was answered", timeout: ACT_WAIT_MS })
    .toBeGreaterThan(0);
  return seen.responses("GET", "/v1/sync").filter((answer) => answer.status === 200).at(-1)?.json;
}

// The records of the store `timing` of the page's database, each as the page kept it.
async function keptTimes(page: Page): Promise<unknown[]> {
  const records: unknown = member(member(JSON.parse(await dump(page)), "stores"), "timing");
  if (!Array.isArray(records)) throw new Error("the dump names no store timing");
  return records;
}

// Where each control of STOOD stands in the window now, by its top, in CSS pixels: the first of each test id that Settings draws.
function topsOf(page: Page): Promise<number[]> {
  return page.evaluate((testids) => testids.map((testid) => {
    const control = document.querySelector('[data-testid="' + testid + '"]');
    if (control === null) throw new Error("Settings draws no " + testid);
    return control.getBoundingClientRect().top;
  }), [...STOOD]);
}

// The controls of STOOD that stand further than STILL_PX from where they stood, each as `<test id>: <before> -> <now>`.
function moved(before: readonly number[], now: readonly number[]): string[] {
  return STOOD.flatMap((testid, at) => {
    const was = before[at] ?? Number.NaN, is = now[at] ?? Number.NaN;
    return Math.abs(is - was) <= STILL_PX ? [] : [testid + ": " + String(was) + " -> " + String(is)];
  });
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("theHoldIsWhatTheNextAnswerCarries", async ({ fresh, guard, browserName }, info) => {
  test.setTimeout(SETTINGS_TEST_MS);
  const poll = declaredPoll("Keep the fixture hold for " + info.project.name + "?");
  const { page, seen } = await ownDevice(fresh, "hold");
  const typed = typedIn(PROSE), answers = "/v1/items/" + poll + "/answer";
  const hold = page.getByTestId("hold"), double = page.getByTestId("double-hold"), line = page.getByTestId("hold-value");
  let drawings = 0;

  // The poll answered on its own screen, A, as the answer number `count` of the test: the body that hera took carries `ms`. The hold's id.
  const answer = async (count: number, ms: number): Promise<string> => {
    await toTheStream(page);
    await open(page, rowOf(page, poll));
    await option(page, "A").click();
    await expect.poll(() => seen.responses("POST", answers).map((taken) => taken.status), { timeout: WRITE_WAIT_MS }).toEqual(Array.from({ length: count + 1 }, () => 202));
    expect(member(seen.bodies("POST", answers)[count], "hold_ms"), "the hold_ms of the answer's body").toBe(ms);
    return String(member(seen.responses("POST", answers)[count]?.json, "hold_id"));
  };
  // That answer undone inside its hold: hera says that the hold is cancelled, and the question is back.
  const undone = async (held: string): Promise<void> => {
    await page.getByTestId("strip-undo").click();
    await expect.poll(() => seen.responses("DELETE", "/v1/holds/" + held), { timeout: WRITE_WAIT_MS })
      .toEqual([{ status: 200, json: expect.objectContaining({ state: "cancelled", target: poll }) }]);
    await expect(page.getByTestId("item")).toHaveAttribute("data-item", poll, { timeout: WRITE_WAIT_MS });
    await expect(option(page, "A")).toBeEnabled({ timeout: WRITE_WAIT_MS });
  };
  // Settings shown by its entry, and loaded again once the record holds `kept`: the controls read what the store keeps.
  const shown = async (): Promise<void> => {
    await openSettings(page);
    drawings += 1;
  };
  const kept = async (settings: Record<string, unknown>, range: string, doubled: boolean): Promise<void> => {
    await expect.poll(() => keptSettings(page), { message: "the record of the settings", timeout: WRITE_WAIT_MS }).toMatchObject(settings);
    await loadedAnew(page);
    drawings += 1;
    await expect(hold).toHaveValue(range);
    await expect(line).toHaveText("Hold " + range + " s");
    if (doubled) await expect(double).toBeChecked();
    else await expect(double).not.toBeChecked();
  };

  // The hold at 5 s: the next answer carries 5,000 ms.
  await shown();
  await hold.fill("5");
  await expect(line).toHaveText("Hold 5 s");
  await kept({ hold_seconds: 5, double_hold: false }, "5", false);
  await undone(await answer(0, 5_000));

  // Doubled: 10,000 ms, the most hera takes.
  await shown();
  await double.check();
  await kept({ hold_seconds: 5, double_hold: true }, "5", true);
  await undone(await answer(1, 10_000));

  // The hold at none: 0 ms, doubled or not, and hera records the answer at its next tick.
  await shown();
  await hold.fill("0");
  await expect(line).toHaveText("Hold 0 s");
  await kept({ hold_seconds: 0, double_hold: true }, "0", true);
  await answer(2, 0);
  await keepRecorded(page, typed);
  await takeSettingsReports(guard, browserName, drawings);
});

test("theDeviceListIsReadOnly", async ({ page, profile, guard, browserName }) => {
  const seen = watch(profile.context);
  await openStream(page);
  await openSettings(page);
  const roster: unknown = member(await lastSync(seen), "roster");
  if (!Array.isArray(roster)) throw new Error("the sync names no roster");
  const own: unknown = roster.find((device: unknown) => member(device, "device_id") === profile.deviceId);

  // As many rows as the roster has devices, this device first, with its word and its key's fingerprint whole.
  const rows = page.getByTestId("device-row"), first = rows.first();
  await expect(rows).toHaveCount(roster.length);
  await expect(first).toHaveAttribute("data-device", profile.deviceId);
  await expect(first).toHaveAttribute("data-own", "true");
  await expect(page.locator('[data-testid="device-row"][data-own="true"]')).toHaveCount(1);
  await expect(first.getByTestId("device-name")).toHaveText(String(member(own, "name")));
  expect(((await first.getByTestId("device-line").textContent()) ?? "").split(" \u00B7 ").at(-1), "the last part of this device's line").toBe(THIS_DEVICE);
  await expect(first.getByTestId("device-key").locator(".mono")).toHaveText(HEX64);
  await expect(first.getByTestId("device-key").locator(".mono")).toHaveText(String(member(own, "sig_key_sha256")));
  // The list offers nothing: approval and revocation are the terminal's.
  await expect(page.getByTestId("roster").locator("button, a, input, select, textarea")).toHaveCount(0);
  await takeSettingsReports(guard, browserName, 1);
});

test("theFullSwipeSwitchIsKept", async ({ fresh, guard, browserName }) => {
  test.setTimeout(SETTINGS_TEST_MS);
  const { page } = await ownDevice(fresh, "swipe");
  await openSettings(page);
  const swipe = page.getByTestId("full-swipe");
  // The settings John has not changed offer the full swipe until the time log says otherwise.
  await expect(swipe).toHaveValue("automatic");

  await swipe.selectOption({ label: "Off" });
  await expect.poll(() => keptSettings(page), { message: "the record of the settings", timeout: WRITE_WAIT_MS }).toMatchObject({ full_swipe: "off" });
  await loadedAnew(page);
  expect(await keptSettings(page)).toMatchObject({ full_swipe: "off", full_swipe_tripped_at: null });
  await expect(swipe).toHaveValue("off");
  await expect(page.getByTestId("full-swipe-trip")).toHaveCount(0);
  // Settings as it was opened, and as the load after it drew it.
  await takeSettingsReports(guard, browserName, 2);
});

test("storageReadsOneOfTheTwoLines", async ({ page, guard, browserName }) => {
  await openStream(page);
  await openSettings(page);
  const storage = page.getByTestId("settings-storage");
  await expect(storage).toBeVisible();
  expect(STORAGE_LINES).toContain(await storage.textContent());
  await takeSettingsReports(guard, browserName, 1);
});

test("theQuickRepliesEditorKeepsHisList", async ({ fresh, guard, browserName }) => {
  test.setTimeout(SETTINGS_TEST_MS);
  const { page } = await ownDevice(fresh, "replies");
  await openSettings(page);
  const fresher = page.getByTestId("reply-new"), add = page.getByTestId("reply-add"), rows = page.getByTestId("reply-row"), count = page.getByTestId("reply-count");
  const keeps = (list: readonly string[]): Promise<void> =>
    expect.poll(() => keptReplies(page), { message: "the quick replies of the settings' record", timeout: WRITE_WAIT_MS }).toEqual(list);
  await expect(rows).toHaveCount(0);
  await expect(count).toHaveText(countOf(0));

  // Two replies added, each by Add.
  await fresher.fill(FIRST_REPLY);
  await add.click();
  await keeps([FIRST_REPLY]);
  await expect(fresher).toHaveValue("");
  await fresher.fill(SECOND_REPLY);
  await add.click();
  await keeps([FIRST_REPLY, SECOND_REPLY]);
  await expect(count).toHaveText(countOf(2));

  // The second moved up.
  await rows.nth(1).getByTestId("reply-up").click();
  await keeps([SECOND_REPLY, FIRST_REPLY]);
  // The first edited, in its own field, and kept once the field is left by Return.
  const field = rows.nth(0).getByTestId("reply-field");
  await field.fill(EDITED_REPLY);
  await field.press("Enter");
  await keeps([EDITED_REPLY, FIRST_REPLY]);
  // One removed.
  await rows.nth(1).getByTestId("reply-remove").click();
  await keeps([EDITED_REPLY]);
  await expect(count).toHaveText(countOf(1));

  // A reply of 41 characters is refused with its line, and nothing is written.
  await fresher.fill(ONE_TOO_MANY);
  await add.click();
  await expect(page.getByTestId("reply-refused")).toHaveText(TOO_LONG);
  await expect(page.getByTestId("reply-status")).toContainText(countOf(1));
  await expect(fresher).toHaveValue(ONE_TOO_MANY);
  await page.waitForTimeout(NOTHING_WRITTEN_MS);
  expect(await keptReplies(page), "the record after the refusal").toEqual([EDITED_REPLY]);
  expect(await shownReplies(page)).toEqual([EDITED_REPLY]);

  // After a reload the rows read as he left them, and the record holds that list.
  await loadedAnew(page);
  await expect.poll(() => shownReplies(page)).toEqual([EDITED_REPLY]);
  await expect(count).toHaveText(countOf(1));
  await expect(page.getByTestId("reply-refused")).toHaveCount(0);
  expect(await keptReplies(page)).toEqual([EDITED_REPLY]);
  // Settings as it was opened, and as the load after it drew it.
  await takeSettingsReports(guard, browserName, 2);
});

// CC-278's review, on the phone projects. The page takes the focus from an item's box as it is put away (src/ui/textFocus.ts), and a blur fires a
// field's `change`, by which this editor keeps a text and takes away a reply with none. So Settings' fields are left out of it: a reply emptied to
// type it anew stands after another app was in front, and after a tap on its field.
test("onAPhoneAQuickReplyEmptiedStandsAfterThePageWasPutAway", async ({ fresh, guard, browserName }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: a keyboard on the screen");
  test.setTimeout(SETTINGS_TEST_MS);
  const { page } = await ownDevice(fresh, "emptied"), size = page.viewportSize();
  if (size === null) throw new Error("the window has no size");
  await openSettings(page);
  await page.getByTestId("reply-new").fill(FIRST_REPLY);
  await page.getByTestId("reply-add").click();
  await expect.poll(() => keptReplies(page), { timeout: WRITE_WAIT_MS }).toEqual([FIRST_REPLY]);
  const field = page.getByTestId("reply-field");
  await field.tap();
  await expect(field).toBeFocused();
  // A window as short as a phone's keyboard leaves it stands in for the keyboard (typed-reply.spec.ts), with which he empties the field.
  await page.setViewportSize({ width: size.width, height: 480 });
  await expect(page.locator(":root")).toHaveAttribute("data-keyboard", "open");
  await field.selectText();
  await field.press("Backspace");
  await expect(field).toHaveValue("");
  const stands = async (when: string): Promise<void> => {
    await page.waitForTimeout(NOTHING_WRITTEN_MS);
    expect([await shownReplies(page), await keptReplies(page)], when).toEqual([[""], [FIRST_REPLY]]);
  };
  await setVisibility(page, "hidden");
  await stands("the page is put away");
  await setVisibility(page, "visible");
  await page.setViewportSize(size);
  await expect(page.locator(":root")).not.toHaveAttribute("data-keyboard");
  await stands("the page is shown again");
  await field.tap();
  await stands("he taps the field again");
  await takeSettingsReports(guard, browserName, 1);
});

// John, 2026-12-09 (J200): "This is the text for the "why" question, although it should be customizable in the Settings".
test("theWhyQuestionIsKeptAsHeLeavesItsFieldAndUseTheDefaultGivesTheBuildsOwnBack", async ({ fresh, guard, browserName }) => {
  test.setTimeout(SETTINGS_TEST_MS);
  const { page } = await ownDevice(fresh, "why");
  await openSettings(page);
  const field = page.getByTestId("why-text"), back = page.getByTestId("why-default");
  const kept = async (): Promise<unknown> => member(await keptSettings(page), "why_question");
  const keeps = (question: string | null): Promise<void> =>
    expect.poll(kept, { message: "the Why question of the settings' record", timeout: WRITE_WAIT_MS }).toBe(question);
  // Where each control under the field stands, by its box's top and height.
  const stand = (): Promise<number[][]> => page.evaluate((testids) => testids.map((testid) => {
    const control = document.querySelector('[data-testid="' + testid + '"]');
    if (control === null) throw new Error("Settings draws no " + testid);
    const box = control.getBoundingClientRect();
    return [box.top, box.height];
  }), [...UNDER_WHY]);
  // He has scrolled the field to where he uses it, with `Use the default` in sight under it. A browser scrolls the pane itself to a control that Tab gives the
  // focus while it is out of sight, as that one is at a phone's height until he scrolls: that is his own press, and no control's move.
  const inSight = (): Promise<void> => field.evaluate((el) => el.scrollIntoView({ block: "center" }));

  // The field is named by its label, holds the build's own question, and says what it is for; the way back has nothing to give.
  await expect(page.getByLabel("Why question")).toHaveValue(WHY_DEFAULT);
  await expect(field).toHaveJSProperty("tagName", "TEXTAREA");
  await expect(field).toHaveAccessibleDescription("What the Why link sends a paused or blocked Pi session, from the fleet's summary. For this device only; left empty, it is the default again.");
  await expect(back).toHaveText("Use the default");
  await expect(back).toBeDisabled();
  await inSight();
  const stood = await stand();

  // A question of two lines, typed with spaces about it: nothing is written while he types, and it is kept, trimmed, once he leaves the field.
  await field.click();
  await field.fill("");
  await field.pressSequentially("  What stops you?");
  await field.press("Enter");
  await field.pressSequentially("And what do you need of me? ");
  await expect(field).toHaveValue("  " + WHY_OWN + " ");
  await expect(back).toBeEnabled();
  await page.waitForTimeout(NOTHING_WRITTEN_MS);
  expect(await kept() ?? null, "nothing is kept of a text he is typing").toBeNull();
  await field.press("Tab");
  await keeps(WHY_OWN);
  await expect(field).toHaveValue(WHY_OWN);
  expect(await stand(), "no control under the field moved").toEqual(stood);

  // After a reload the field reads as he left it.
  await loadedAnew(page);
  await expect(field).toHaveValue(WHY_OWN);
  await expect(back).toBeEnabled();
  expect(await kept()).toBe(WHY_OWN);
  await inSight();

  // The field left empty is the build's own question again.
  await field.fill("   ");
  await field.press("Tab");
  await keeps(null);
  await expect(field).toHaveValue(WHY_DEFAULT);
  await expect(back).toBeDisabled();

  // Use the default gives it back too, and drops what was typed since; and no control moved by any of it.
  await field.fill(WHY_OWN);
  await field.press("Tab");
  await keeps(WHY_OWN);
  await field.fill(WHY_HALF);
  await back.click();
  await keeps(null);
  await expect(field).toHaveValue(WHY_DEFAULT);
  await expect(back).toBeDisabled();
  expect(await stand(), "no control under the field moved").toEqual(stood);

  // A text that stands typed when Settings goes, the field never left, is kept: the page goes to the list by its navigation's key or link.
  await field.fill(WHY_HALF);
  await toTheStream(page);
  await keeps(WHY_HALF);
  await openSettings(page);
  await expect(field).toHaveValue(WHY_HALF);
  // Settings as it was opened twice, and as the load drew it.
  await takeSettingsReports(guard, browserName, 3);
});

test("aThemeChosenInOneTabIsTheOthersAtOnce", async ({ fresh, guard, browserName }) => {
  test.setTimeout(SETTINGS_TEST_MS);
  const { page } = await ownDevice(fresh, "theme");
  // A second tab of the browser, at the stream.
  const second = await fresh.newPage();
  await openStream(second);
  await markWindow(second);
  const root = page.locator("html"), others = second.locator("html");
  await openSettings(page);
  await expect(root).not.toHaveAttribute("data-theme");
  await expect(others).not.toHaveAttribute("data-theme");

  // Dark, chosen in the first: the second's root says so within the time, and was not loaded for it.
  await page.getByTestId("theme-dark").click();
  await expect(root).toHaveAttribute("data-theme", "dark");
  await expect(others).toHaveAttribute("data-theme", "dark", { timeout: THEME_TOLD_MS });
  expect(await sameWindow(second), "the second tab is the page it was").toBe(true);

  // System, chosen again: the attribute is gone from both.
  await page.getByTestId("theme-system").click();
  await expect(root).not.toHaveAttribute("data-theme");
  await expect(others).not.toHaveAttribute("data-theme", { timeout: THEME_TOLD_MS });
  expect(await sameWindow(second), "the second tab is the page it was").toBe(true);
  await expect.poll(async () => member(await keptSettings(page), "theme"), { timeout: WRITE_WAIT_MS }).toBe("system");
  await takeSettingsReports(guard, browserName, 1);
});

// The Home Assistant path as hera serves it to a run whose notifier is off, and its other states staged: a device
// is named by a sync altered on its way (`alter`). The name that hera itself serves once the notifier is on for a
// phone is held where a gateway runs so, by `step1TheNotifierIsOnForThePhoneAndPostsNothingForWhatStood` of
// zzzz-notifier.spec.ts, and the path's `off` once that phone is revoked by its `row16RevokingThePhoneEndsThePath`.
test("theHomeAssistantPathIsShownAndNotOffered", async ({ page, profile, guard, browserName }) => {
  const seen = watch(profile.context);
  await openStream(page);
  await openSettings(page);
  const path = page.getByTestId("ha-path"), device = page.getByTestId("ha-device");
  const notifier = member(member(await lastSync(seen), "health"), "notifier"), state = String(member(notifier, "state")), named: unknown = member(notifier, "device");

  // The path's state as hera served it, with since when where hera says; and no control.
  const shown = (await page.getByTestId("ha-state").textContent()) ?? "";
  if (member(notifier, "since") === null) expect(shown).toBe(state);
  else expect(shown.startsWith(state + " since "), "the path's state, " + shown + ", begins with the served " + state).toBe(true);
  await expect(path.locator("button, a, input, select, textarea")).toHaveCount(0);
  // The device hera sends through it is named only while hera names one.
  if (typeof named === "string") await expect(device).toHaveText(named);
  else await expect(device).toHaveCount(0);

  // A sync that names a device: the path shows its name, as served. The stream's first frame is hera's own
  // health, which would take the place of the sync's: while the stream waits, the page's health is its last sync's.
  await page.route(STREAM, () => undefined);
  try {
    await alter(page, SYNCS, (answer) => {
      const heras = objectOf(answer), health = objectOf(heras["health"]);
      return { ...heras, health: { ...health, notifier: { ...objectOf(health["notifier"]), device: PHONE } } };
    });
    await paced(page);
    await page.reload();
    await expect(page.getByTestId("settings")).toBeVisible({ timeout: LIVE_WAIT_MS });
    await expect(device).toHaveText(PHONE, { timeout: LIVE_WAIT_MS });
    await expect(path.locator("button, a, input, select, textarea")).toHaveCount(0);
  } finally {
    // The page as hera would have it: nothing of it is answered by the test any more, and it is loaded again.
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await loadedAnew(page);
  }
  if (typeof named !== "string") await expect(device).toHaveCount(0);
  // Settings as it was opened, and as each of the two loads drew it.
  await takeSettingsReports(guard, browserName, 3);
});

test("theInstallHintShowsInATab", async ({ page, guard, browserName }) => {
  await openStream(page);
  await openSettings(page);
  // A test's page is a tab, and no installed app's window.
  expect(await page.evaluate(() => matchMedia("(display-mode: standalone)").matches)).toBe(false);
  await expect(page.getByTestId("install-hint")).toHaveText(INSTALL_HINT);
  await takeSettingsReports(guard, browserName, 1);
});

// J238 (John, 2026-12-17). The block of this browser's notifications offers only what the browser can do, each choice by
// its own model's word. A page of this file has no worker (the fixtures block one), so it has no registration to raise a
// notification of its own through, and the choice of the page's own is drawn in no engine. In WebKit and in Firefox, whose
// pages are given no `PushManager` (fixtures.ts), web push cannot be had either: the block is its name and the one line
// that says so, where nothing was drawn before and he was left to guess, and it holds no control. Chromium keeps the
// engine's own manager: `Off` and the choice of web push, `Off` the one chosen. A headless Chromium refuses the
// permission of notifications, so the block reads `blocked` there, under the line that says where the permission is: of
// web push, the one choice that browser is offered. What a press does is push.spec.ts's and notify-here.spec.ts's, which
// allow the worker.
test("theNotificationsOfferOnlyWhatThisBrowserCanDoAndSayWhereItCanDoNone", async ({ page, guard, browserName }) => {
  await openStream(page);
  await openSettings(page);
  const block = page.getByTestId("notifications");
  await expect(block).toBeVisible();
  await expect(block.getByRole("heading")).toHaveText("Notifications");
  await expect(block).toHaveAttribute("data-here", "unsupported");
  await expect(page.getByTestId("notify-open")).toHaveCount(0);
  if (browserName === "chromium") {
    await expect(block).toHaveAttribute("data-push", "blocked", { timeout: LIVE_WAIT_MS });
    await expect(block.getByRole("radiogroup", { name: "Notifications" }).getByRole("radio")).toHaveText(["Off", "Always, by web push"]);
    await expect(block).toHaveAttribute("data-choice", "off");
    await expect(page.getByTestId("notify-off")).toBeChecked();
    await expect(page.getByTestId("notify-always")).not.toBeChecked();
    // Where the page's own is not offered no page listens in the background, and the line of web push says nothing of a tab that stays
    // connected (CC-206): it is its first sentence alone.
    await expect(page.getByTestId("notify-always-says")).toHaveText("hera sends them through this browser's push service (Mozilla's for Firefox, Apple's for Safari, Google's for Chrome), "
      + "encrypted to this browser, even with no Inbox tab open.");
    await expect(page.getByTestId("notify-none")).toHaveCount(0);
    await expect(page.getByTestId("notify-line")).toHaveText("Web push is blocked for this site in the browser's settings");
  } else {
    await expect(block).toHaveAttribute("data-push", "unsupported");
    await expect(page.getByTestId("notify-none")).toHaveText("This browser cannot show the Inbox's notifications.");
    await expect(block.getByRole("radio")).toHaveCount(0);
    await expect(block.locator("button, a, input, select, textarea")).toHaveCount(0);
    await expect(page.getByTestId("notify-line")).toHaveCount(0);
  }
  await takeSettingsReports(guard, browserName, 1);
});

test("theTimeLogIsAFileMadeInThePage", async ({ page, guard, browserName }, info) => {
  test.setTimeout(SETTINGS_TEST_MS);
  // A notice of the test's own, which a test opens and leaves with nothing written: the log's record of an item that was left.
  const reason = "e2e settings " + info.project.name + " " + String(Date.now());
  raiseNotice(reason);
  try {
    await openStream(page);
    await expect(noticeRow(page, reason)).toBeVisible({ timeout: ROW_WAIT_MS });
    await open(page, noticeRow(page, reason), "notice");
    await backToTheStream(page);
    await expect.poll(async () => (await keptTimes(page)).length, { message: "the records of the time log", timeout: WRITE_WAIT_MS }).toBeGreaterThan(0);
    await openSettings(page);
    await page.waitForTimeout(SHOWN_QUIET_MS);

    // Every request of the page from the press on, whatever asks for it, but the report of the press itself as a
    // touch (CC-16), which a page in front may send for any key or pointer that goes down.
    const asked: string[] = [];
    page.on("request", (request) => {
      const call = request.method() + " " + request.url();
      if (call !== "POST " + readEnv().origin + "/v1/presence") asked.push(call);
    });
    const [download] = await Promise.all([page.waitForEvent("download", { timeout: WRITE_WAIT_MS }), page.getByTestId("export-times").click()]);
    expect(download.suggestedFilename()).toBe(TIME_LOG);
    const records: unknown = JSON.parse(readFileSync(await download.path(), "utf8"));
    if (!Array.isArray(records)) throw new Error("the time log's file is no array");
    const [first]: unknown[] = records;
    expect(Object.keys(objectOf(first)).sort(), "the keys of the file's first record").toEqual([...RECORD_KEYS].sort());
    // The file is the store's records, and was made of them in the page: nothing was asked of hera, or of anyone.
    expect(records).toEqual((await keptTimes(page)).map((record) => member(record, "value")));
    expect(asked, "the requests between the press and the file").toEqual([]);
    await expect(page.getByTestId("export-times")).toBeEnabled();
  } finally {
    noNotice();
  }
  await takeSettingsReports(guard, browserName, 1);
});

// The undo strip stands on every paired screen, Settings among them, where it is drawn in a room of one height that
// the frame keeps for it, with a strip or without (W5's fix wave, X13): before that the strip took its own room
// above Settings' scroller as it came, and gave it back as it went, and each of those steps moved every control
// of Settings under the finger, a quick reply's Remove among them, which writes at once and cannot be undone. A
// notice is marked read under a hold of 10 s, a write that types nothing, and Settings is opened within the hold:
// the two controls are read with the strip's Undo standing, and again once Undo was pressed, at which the strip
// holds nothing. Those are the strip's two steps here: an Undo that hera takes leaves no outcome in the strip, and
// neither does a mark whose hold has ended; an outcome's line is an answer's, which would type into a session.
test("theStripsStepsMoveNoControlOfSettings", async ({ fresh, guard, browserName }, info) => {
  test.skip(!STRIP_PROJECTS.includes(info.project.name), "one engine in each layout: " + STRIP_PROJECTS.join(" and "));
  test.setTimeout(SETTINGS_TEST_MS);
  const reason = "e2e settings strip " + info.project.name + " " + String(Date.now());
  raiseNotice(reason);
  try {
    const { page, seen } = await ownDevice(fresh, "strip");
    const line = page.getByTestId("strip-line"), undo = page.getByTestId("strip-undo");

    // The hold at 5 s and doubled, the most hera takes, so that Settings is reached well inside it; and one quick reply, whose Remove is read.
    await openSettings(page);
    await page.getByTestId("hold").fill("5");
    await page.getByTestId("double-hold").check();
    await page.getByTestId("reply-new").fill(FIRST_REPLY);
    await page.getByTestId("reply-add").click();
    await expect.poll(() => keptSettings(page), { message: "the record of the settings", timeout: WRITE_WAIT_MS })
      .toMatchObject({ hold_seconds: 5, double_hold: true, quick_replies: [FIRST_REPLY] });

    // The notice marked read, by Mark read of its item's menu, which every layout has: hera holds the mark, and the strip offers Undo.
    await toTheStream(page);
    await expect(noticeRow(page, reason)).toBeVisible({ timeout: ROW_WAIT_MS });
    const id = await open(page, noticeRow(page, reason), "notice"), marks = "/v1/items/" + id + "/read";
    await page.getByTestId("item-menu").click();
    await page.getByTestId("menu-read").click();
    await expect(line).toHaveText(MARKED_READ);
    await expect.poll(() => seen.responses("POST", marks).map((answer) => answer.status), { message: "hera took the mark, and holds it", timeout: WRITE_WAIT_MS }).toEqual([202]);
    expect(member(seen.bodies("POST", marks)[0], "hold_ms"), "the hold that the mark carries").toBe(HELD_MS);
    const hold = String(member(seen.responses("POST", marks)[0]?.json, "hold_id"));

    // Settings within the hold, the strip standing over it with its Undo.
    await openSettings(page);
    await expect(undo).toBeVisible();
    await expect(line).toHaveText(MARKED_READ);
    const withUndo = await topsOf(page);

    // Undo, which hera takes: the strip holds nothing, and neither control has moved.
    await undo.click();
    await expect.poll(() => seen.responses("DELETE", "/v1/holds/" + hold), { message: "hera cancelled the hold", timeout: WRITE_WAIT_MS })
      .toEqual([{ status: 200, json: expect.objectContaining({ state: "cancelled", target: id }) }]);
    await expect(undo).toHaveCount(0);
    await expect(line).toHaveCount(0);
    expect(moved(withUndo, await topsOf(page)), "the controls that moved as Undo emptied the strip, from " + JSON.stringify(withUndo)).toEqual([]);

    // Nothing is left changed: the one mark was undone, and the notice stands in the stream as it stood.
    await toTheStream(page);
    await expect(rowOf(page, id)).toBeVisible({ timeout: ROW_WAIT_MS });
    expect(seen.responses("POST", marks).map((answer) => answer.status), "the one mark, which was undone").toEqual([202]);
  } finally {
    noNotice();
  }
  // Settings was drawn twice, once to set the hold and once under the strip.
  await takeSettingsReports(guard, browserName, 2);
});

// Under 700 no line that comes and goes over Settings moves a control of it (W7's Task 17; W5's fix wave, X13,
// which gave the undo strip its room there and parked the rest by name, `the stillness of the frame's own detail
// pane beyond the strip`). Settings stands in the frame's own detail pane, the one pane on a phone, where the
// frame pins the freshness line, the notice and a failed pairing's line over it: each took its own height above
// the scroller, so that a freshness line whose words wrapped, and a failed pairing's line, moved every control of
// Settings, a quick reply's Remove among them, which writes at once and cannot be undone. The freshness line
// keeps a row of one height now, over which a line that wraps lies, and the notice and a failed pairing's line
// are laid over the top of the scroller, in one part of no height. The page's syncs are given a health that says
// the scanner silent and the notifications down, by which the freshness line gains two segments and wraps; and a
// link that is no pairing link is opened in the paired page, whose line then stands over Settings until the next
// load. Every control of Settings is read before, while and after each line stands.
test("noLineMovesSettingsControls", async ({ page, guard, browserName }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: one pane, in which the lines stand over Settings");
  test.setTimeout(SETTINGS_TEST_MS);
  await openStream(page);
  await openSettings(page);
  await live(page);
  const plain = await standsAtRest(page, CONTROLS, DETAIL_SCROLLER);
  expect(Object.keys(plain.boxes).length, "the controls of Settings, of " + JSON.stringify(plain)).toBeGreaterThan(3);
  expect(outsideTheWindow(plain), "the controls that reach outside the window").toEqual([]);
  expect([plain.failed, plain.failedHeight], "no failed pairing's line stands yet").toEqual(["", 0]);

  // The freshness line: two segments more, and its words wrap. The page does not hear its stream in any of the three readings.
  const line = await unheardFreshness(page);
  try {
    const short = await standsAtRest(page, CONTROLS);
    await line.longer();
    await expect(page.getByTestId("freshness")).toContainText(SCANNER_SILENT);
    const long = await standsAtRest(page, CONTROLS);
    expect(long.freshnessHeight, "the line's words wrap: it is drawn taller than its one line, of " + JSON.stringify([short.freshnessHeight, long.freshnessHeight]))
      .toBeGreaterThan(short.freshnessHeight);
    expect(movedSince(short, long), "the controls that moved as the freshness line grew, from " + JSON.stringify(short)).toEqual([]);
    await line.shorter();
    const again = await standsAtRest(page, CONTROLS);
    expect(again.freshnessHeight, "the line is one line again").toBe(short.freshnessHeight);
    expect(movedSince(short, again), "the controls that moved as the freshness line shrank, from " + JSON.stringify(short)).toEqual([]);
  } finally {
    await line.end();
  }

  // A failed pairing's line: a link that is no pairing link, opened in this paired page, and then Settings, over which the line stands.
  await paced(page);
  await page.goto("/pair#nonsense");
  await expect(page.getByTestId("pair-failed")).toHaveText(NOT_A_PAIRING_LINK, { timeout: LIVE_WAIT_MS });
  await openSettings(page);
  await live(page);
  const under = await standsAtRest(page, CONTROLS, DETAIL_SCROLLER);
  expect([under.failed, under.failedHeight > 0], "the line stands, with its height, in the reading of the controls").toEqual([NOT_A_PAIRING_LINK, true]);
  // It is laid over the top of the pane's scroller, which is where it stood.
  expect(Math.abs(under.failedTop - under.scrollerTop), "how far the line's top stands from the scroller's, of " + JSON.stringify([under.failedTop, under.scrollerTop])).toBeLessThanOrEqual(STILL_PX);
  expect(under.scrollerTop, "the scroller's top under the line").toBe(plain.scrollerTop);
  expect(movedSince(plain, under), "the controls that stand elsewhere under a failed pairing's line, from " + JSON.stringify(plain)).toEqual([]);
  // The line goes with the next load, and the controls are where they stood.
  await loadedAnew(page);
  const after = await standsAtRest(page, CONTROLS);
  expect([after.failed, after.failedHeight], "the line went with the load").toEqual(["", 0]);
  expect(movedSince(plain, after), "the controls that moved as a failed pairing's line went, from " + JSON.stringify(plain)).toEqual([]);
  // Settings was drawn three times: at first, under the failed pairing's line, and after the load.
  await takeSettingsReports(guard, browserName, 3);
});
