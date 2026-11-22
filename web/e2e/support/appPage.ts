// What the specs of the history, Health and Settings do to a page beyond the
// earlier helpers: a second browser paired beside the worker's own, the
// three roots opened by their entries of the navigation, the device's
// alarms as Health draws them, and a sync asked for now.
import type { BrowserContext, Page } from "@playwright/test";
import { expect, LIVE_WAIT_MS, pairIn } from "../fixtures";
import type { Guard } from "../fixtures";
import { uniqueName } from "./gateway";
import { ACT_WAIT_MS, setVisibility, takeSelectReports } from "./page";

// A second browser, paired in the test's own profile with no one at the
// terminal: its page, left on Health, and its device. It is a device of its
// own beside the worker's profile, on which it raises the alarm of a pairing
// that browser did not make (the design, 5.5), and it is revoked when the
// test's profile is closed (`fresh`, fixtures.ts).
export function secondProfile(fresh: BrowserContext): Promise<{ page: Page; deviceId: string }> {
  return pairIn(fresh, uniqueName("pw2"));
}

// A root opened as John opens it: its entry of the navigation is pressed, and its screen awaited.
async function openRoot(page: Page, entry: string, screen: string): Promise<void> {
  await page.getByTestId(entry).click({ timeout: ACT_WAIT_MS });
  await expect(page.getByTestId(screen)).toBeVisible({ timeout: ACT_WAIT_MS });
}

export function openHistory(page: Page): Promise<void> {
  return openRoot(page, "nav-history", "history");
}

export function openHealth(page: Page): Promise<void> {
  return openRoot(page, "nav-health", "health");
}

export function openSettings(page: Page): Promise<void> {
  return openRoot(page, "nav-settings", "settings");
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
