// What the specs of the history, Health and Settings do to a page beyond the
// earlier helpers: a second browser paired beside the worker's own, the
// roots opened by their entries of the navigation, the device's alarms as
// Health draws them, and a sync asked for now. And what those specs ask of
// the fixture fleet and read of a page alike, written once: the routine
// poll that a test declares for dev-prose and answers, a notice of
// dev-limited's raised and ended, the window marked so that a load of the
// page would show, and the lines and patterns that more than one of them
// reads.
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { expect, historyPaced, LIVE_WAIT_MS, pairIn } from "../fixtures";
import type { Guard } from "../fixtures";
import { declare, scan, typedOnce } from "./fleet";
import { setFleet } from "./fleetPage";
import { uniqueName } from "./gateway";
import { ACT_WAIT_MS, open, option, RECORDED_WAIT_MS, rowOf, setVisibility, takeSelectReports } from "./page";

// A second browser, paired in the test's own profile with no one at the
// terminal: its page, left on Health, and its device. It is a device of its
// own beside the worker's profile, on which it raises the alarm of a pairing
// that browser did not make (the design, 5.5), and it is revoked when the
// test's profile is closed (`fresh`, fixtures.ts).
export function secondProfile(fresh: BrowserContext): Promise<{ page: Page; deviceId: string }> {
  return pairIn(fresh, uniqueName("pw2"));
}

// The most pages of an item's or a chat's that stand one over another before a root's: a chat opened from an item, over that item.
const PUSHED_MOST = 3;

// Which page of an item's or a chat's is in front of `page`, by its screen and its item; empty where neither is.
function pushedInFront(page: Page): Promise<string> {
  return page.evaluate(() => [...document.querySelectorAll('[data-testid="chat"], [data-testid="item"]')]
    .map((screen) => (screen.getAttribute("data-testid") ?? "") + " " + (screen.getAttribute("data-item") ?? "")).join(", "));
}

// A root opened as John opens it: its entry of the navigation is pressed, and its screen awaited. On an item's page and a chat's in one column the navigation is not
// drawn (J116): there he goes back first, by the page's own Back, a chat's and then that of the item it was opened over, to where the navigation is, and presses the
// entry there.
async function openRoot(page: Page, entry: string, screen: string): Promise<void> {
  const app = page.getByTestId("app");
  for (let pages = 0; pages < PUSHED_MOST && await app.getAttribute("data-pushed") === "true"; pages += 1) {
    const front = await pushedInFront(page);
    await page.getByTestId("item-back").or(page.getByTestId("chat-back")).click({ timeout: ACT_WAIT_MS });
    await expect.poll(() => pushedInFront(page), { message: "the page went back from " + front, timeout: ACT_WAIT_MS }).not.toBe(front);
  }
  await page.getByTestId(entry).click({ timeout: ACT_WAIT_MS });
  await expect(page.getByTestId(screen)).toBeVisible({ timeout: ACT_WAIT_MS });
}

// The History, once the page's device has pages of hera's history to spend
// on the showing (`historyPaced` of fixtures.ts): a showing reads up to five
// of the ten that hera gives a device at once, so the entry is pressed only
// where the page's context has asked for fewer than five in the last minute.
// A device that has shown no History in that minute waits for nothing, which
// is every first showing on a device of a test's own; the worker's device,
// which one test after another shows the History on, each from a document of
// its own, waits its turn here. A second showing in one document within the
// minute waits too, and then reads: by the wait's end the model's own minute
// since its last read has run out, and the device has the pages again.
export async function openHistory(page: Page): Promise<void> {
  await historyPaced(page);
  await openRoot(page, "nav-history", "history");
}

export function openHealth(page: Page): Promise<void> {
  return openRoot(page, "nav-health", "health");
}

export function openSettings(page: Page): Promise<void> {
  return openRoot(page, "nav-settings", "settings");
}

// The stream's root, from whatever stands in front.
export function toTheStream(page: Page): Promise<void> {
  return openRoot(page, "nav-stream", "stream");
}

// Settings draws one select, the full swipe's, and WebKit reports each
// select it draws as an inline style of its own making (support/page.ts,
// takeSelectReports): a test that drew Settings `drawings` times takes
// exactly those reports out of the guard, and in Chromium expects none.
const SETTINGS_SELECTS = 1;

export function takeSettingsReports(guard: Guard, engine: string, drawings: number): Promise<void> {
  return takeSelectReports(guard, engine, drawings, SETTINGS_SELECTS);
}

// The ids of the device's alarms that Health draws now, in its order: the page stands on Health.
export async function alarmIds(page: Page): Promise<string[]> {
  await expect(page.getByTestId("health")).toBeVisible();
  const ids = await page.getByTestId("alarm").evaluateAll((drawn) => drawn.map((alarm) => alarm.getAttribute("data-alarm")));
  return ids.map((id) => id ?? "");
}

// A sync from the cursor, now: the page is told that it is hidden and then
// that it is shown, at which it syncs and opens its stream anew, and its
// line is awaited until it reads live again.
export async function syncNow(page: Page): Promise<void> {
  const line = page.getByTestId("freshness");
  await setVisibility(page, "hidden");
  await expect(line).toHaveAttribute("data-state", "hidden");
  await setVisibility(page, "visible");
  await expect(line).toHaveAttribute("data-state", "live", { timeout: LIVE_WAIT_MS });
}

// The sessions of the fleet that these specs ask through, by their titles.
export const PROSE = "dev-prose";
export const LIMITED = "dev-limited";
// The poll an answering test declares for dev-prose: two options, of which A is taken, and what the pane then shows.
// The labels of a declared poll's options (`declaredPoll`): A and B.
export const KEEP = "Keep", LET_GO = "Let go";
const KEEP_TYPED = "> " + KEEP;
// hera's line for an answer that it recorded (C11).
const RECORDED = "\u2713 Recorded";

// The two lines of 5.4, one of which a device's storage reads, in Health and in Settings.
export const STORAGE_LINES: readonly string[] = ["Storage: persistent", "Storage: the browser may clear it, and this browser would then be paired again"];
// A key's fingerprint, whole.
export const HEX64 = /^[0-9a-f]{64}$/;
// Every sync of a page, whatever its query.
export const SYNCS = "**/v1/sync*";

// A routine poll declared for dev-prose under `ask`, and paged: its item's id.
export function declaredPoll(ask: string): string {
  const id = "ask:" + declare(PROSE, ["--ask", ask, "--option", "A|" + KEEP, "--option", "B|" + LET_GO]);
  scan();
  return id;
}

// A of such a poll, once it is sent: hera records it within `within`, and dev-prose's pane, which showed the typed
// lines `typed`, takes A's label and nothing else.
export async function keepRecorded(page: Page, typed: readonly string[], within: number = RECORDED_WAIT_MS): Promise<void> {
  await expect(page.getByTestId("strip-line")).toHaveText(RECORDED, { timeout: within });
  await typedOnce(PROSE, typed, KEEP_TYPED);
}

// The poll `id` answered on its own screen, A, by the device of `page`, which stands at the stream, and that
// answer recorded.
export async function answered(page: Page, id: string, typed: readonly string[], within: number = RECORDED_WAIT_MS): Promise<void> {
  await open(page, rowOf(page, id));
  await option(page, "A").click();
  await keepRecorded(page, typed, within);
}

// dev-limited's hold set to `value`, a reason or `none`.
function holdLimited(value: string): void {
  setFleet([LIMITED, "hold=" + value]);
}

// A notice of the test's own: a key withheld from dev-limited for `reason`, which no other test gave, begun now,
// whatever hold a test before left, and paged. The test ends it (`noNotice`) in a `finally`.
export function raiseNotice(reason: string): void {
  holdLimited("none");
  scan();
  holdLimited(reason);
  scan();
}
export function noNotice(): void {
  holdLimited("none");
}

// The notice of `reason`, as the stream of `page` draws it: its item's own row. A row of what was, of a notice hera took, is no item's
// (src/core/stream/stable.ts) and stands until John's next act on the list.
export function noticeRow(page: Page, reason: string): Locator {
  return page.locator('[data-testid="row"][data-item][data-kind="notice"]').filter({ hasText: reason });
}

// The name, on a page's window, of the mark that a load of the page would take away.
const NOT_LOADED = "inboxE2eNotLoaded";

// The window of `page` marked, and whether it still is: a page that was loaded since has a window without the mark.
export async function markWindow(page: Page): Promise<void> {
  await page.evaluate((name) => { Reflect.set(window, name, true); }, NOT_LOADED);
}
export function sameWindow(page: Page): Promise<boolean> {
  return page.evaluate((name) => Reflect.get(window, name) === true, NOT_LOADED);
}
