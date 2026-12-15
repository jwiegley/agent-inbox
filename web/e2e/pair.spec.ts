// Pairing with no one at the terminal, and the first sync, in both engines
// (the design, 5.2 to 5.4 and section 11): `agent-inbox pair` is a child of
// the test, the browser opens the link it prints, and the test answers the
// terminal's question once the two comparison codes are the same. The
// worker's own profile is paired once, by the fixture; a test that pairs,
// fails to pair or loses its pairing does so in a profile of its own.
import type { BrowserContext, Page } from "@playwright/test";
import { expect, FORBIDDEN_LINE, noteDevice, pairCode, pairIn, takeLines, test, UNAUTHORIZED_LINE } from "./fixtures";
import { takeSettingsReports } from "./support/appPage";
import { readEnv } from "./support/env";
import { revoke, startPair, uniqueName } from "./support/gateway";

// How long a wait has for what follows hera's own work: the answer to a poll
// that is made every 2 s, or the end of a stream that a revocation closes
// within 15 s.
const HERA_WAIT_MS = 30_000;

// The nine stores of the database `inbox` (the design, 7.3), each holding nothing.
const EMPTY_STORES = { audit: 0, cache: 0, drafts: 0, journal: 0, key: 0, marks: 0, outbox: 0, settings: 0, timing: 0 };

// The device id that Health shows in its block for this device, once the page is paired and its frame stands.
async function healthDeviceId(page: Page): Promise<string> {
  await page.getByTestId("nav-health").click();
  await expect(page).toHaveURL(/\/health$/);
  const id = page.getByTestId("this-device").getByTestId("device-id");
  await expect(id).toHaveText(/\S/);
  return (await id.textContent()) ?? "";
}

test("aBrowserPairsAndItsFirstSyncGoesLive", async ({ page, profile }) => {
  await page.goto("/stream");
  const freshness = page.getByTestId("freshness");
  await expect(freshness).toHaveAttribute("data-state", "live");
  // The line begins with what the page hears of hera; what hera's health and counts report amiss follows it.
  await expect(freshness).toHaveText(/^Live \u00B7 synced \d+ s ago/);
  await expect(page).toHaveTitle(/^(?:\(\d+\) )?Inbox$/);                                             // the count first (J224)
  // This device stands at Health's foot (section 8): its id, its key's fingerprint, the storage line and the bundle.
  await page.getByTestId("nav-health").click();
  await expect(page).toHaveURL(/\/health$/);
  const device = page.getByTestId("this-device");
  await expect(device.getByTestId("device-id")).toHaveText(profile.deviceId);
  await expect(device.getByTestId("device-fingerprint")).toHaveText(/^[0-9a-f]{64}$/);
  await expect(device.getByTestId("device-bundle")).toHaveText(readEnv().bundle);
  await expect(device.getByTestId("device-storage")).toHaveText(/^Storage: (persistent|the browser may clear it, and this browser would then be paired again)$/);
});

test("theFragmentIsGoneBeforeAnythingIsSent", async ({ fresh }) => {
  const pairing = startPair(uniqueName("frag")), page = await fresh.newPage(), api: string[] = [];
  page.on("request", (r) => { if (new URL(r.url()).pathname.startsWith("/v1/")) api.push(r.url()); });
  await page.goto(await pairing.link());
  await expect(page.getByTestId("pair-button")).toHaveText("Pair this browser");
  // On a pairing screen nothing is wrong and nothing is offline: the freshness line says that the browser is not paired, with no dot of a fault.
  const freshness = page.getByTestId("freshness");
  await expect(freshness).toHaveText("This browser is not paired.");
  await expect(freshness).toHaveAttribute("data-state", "unpaired");
  await expect(freshness.locator(".freshness-dot")).toHaveCount(0);
  expect(new URL(page.url()).hash).toBe("");
  expect(new URL(page.url()).pathname).toBe("/pair");
  expect(api).toEqual([]);                                          // nothing before the tap (5.2 step 3)
  pairing.kill();
});

test("aReloadKeepsThePairing", async ({ page, profile }) => {
  await page.goto("/stream");
  const freshness = page.getByTestId("freshness");
  await expect(freshness).toHaveAttribute("data-state", "live");
  await page.reload();
  await expect(freshness).toHaveAttribute("data-state", "live");
  expect(await healthDeviceId(page)).toBe(profile.deviceId);
});

test("returnPressesThePairButton", async ({ fresh, guard }) => {
  const pairing = startPair(uniqueName("return")), page = await fresh.newPage();
  await page.goto(await pairing.link());
  await expect(page.getByTestId("pair-button")).toBeFocused();     // the button had the focus, and nothing was clicked
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("pair-code")).toBeVisible();
  pairing.kill();
  // The page asks hera while it waits, and the browser writes down each refusal: the page is closed, and they are taken out.
  await page.close();
  takeLines(guard, FORBIDDEN_LINE);
});

test("aReloadWhileHeraWaitsShowsTheSameCode", async ({ fresh, guard }) => {
  const pairing = startPair(uniqueName("reload")), page = await fresh.newPage();
  await page.goto(await pairing.link());
  await page.getByTestId("pair-button").click();
  const code = await pairCode(page);
  await page.reload();
  await expect(page.getByTestId("pair-code")).toHaveText("Confirm on hera: " + code);
  expect(await pairing.shown()).toBe(code);
  // Paired by hand: the device is noted, so that the profile's end revokes it as it does a device of pairIn.
  noteDevice(fresh, await pairing.confirm());
  await expect(page.getByTestId("freshness")).toHaveAttribute("data-state", "live", { timeout: HERA_WAIT_MS });
  // The refusals of the questions asked while hera waited; once the page is live it is refused nothing.
  takeLines(guard, FORBIDDEN_LINE);
});

test("anUnknownCodeIsRefusedInHerasWords", async ({ fresh, guard }) => {
  const page = await fresh.newPage();
  await page.goto("/pair#AAAAAAAAAAAAAAAAAAAAAA");
  await page.getByTestId("pair-button").click();
  await expect(page.getByTestId("pair-failed")).toHaveText("Pairing code invalid or expired: run agent-inbox pair again.");
  await page.reload();
  await expect(page.getByTestId("app")).toHaveAttribute("data-phase", "unpaired");
  await expect(page.getByTestId("unpaired")).toBeVisible();
  // The one refusal, of the one code that was sent.
  expect(takeLines(guard, UNAUTHORIZED_LINE)).toBe(1);
});

test("pastedTextIsALinkACodeOrNeither", async ({ fresh }) => {
  const pairing = startPair(uniqueName("paste")), page = await fresh.newPage();
  await page.goto("/");
  const field = page.getByTestId("pair-paste");
  await field.pressSequentially("some words");
  await field.press("Enter");
  await expect(page.getByTestId("pair-failed")).toHaveText("Not a pairing link.");
  await field.fill(await pairing.link());
  await field.press("Enter");
  await expect(page.getByTestId("pair-button")).toBeVisible();
  await page.goto("/pair#nonsense");                                // a fragment that is no code
  await expect(page.getByTestId("pair-failed")).toHaveText("Not a pairing link.");
  pairing.kill();
});

test("codesThatDifferStopThePairing", async ({ fresh }) => {
  const pairing = startPair(uniqueName("differ")), page = await fresh.newPage();
  // hera's own answer, with the last digit of its comparison code moved on by one.
  await page.route("**/v1/pair", async (route) => {
    const response = await route.fetch();
    const answer: Record<string, unknown> = await response.json();
    const heras = answer.comparison_code;
    if (typeof heras !== "string" || !/^\d{6}$/.test(heras)) throw new Error("hera's answer holds no comparison code");
    const changed = heras.slice(0, 5) + String((Number(heras.slice(5)) + 1) % 10);
    await route.fulfill({ response, json: { ...answer, comparison_code: changed } });
  });
  await page.goto(await pairing.link());
  await page.getByTestId("pair-button").click();
  await expect(page.getByTestId("pair-failed")).toHaveText("Pairing failed: codes differ");
  await page.reload();
  await expect(page.getByTestId("unpaired")).toBeVisible();
  pairing.kill();
});

test("aSecondLinkAsksBeforeItReplaces", async ({ fresh }) => {
  const first = await pairIn(fresh, uniqueName("first"));
  await first.page.close();

  const declined = startPair(uniqueName("declined")), page = await fresh.newPage();
  await page.goto(await declined.link());
  await expect(page.getByTestId("pair-question")).toHaveText("Replace this browser's pairing?");
  await expect(page.getByTestId("pair-replace")).toHaveText("Replace");
  await expect(page.getByTestId("pair-button")).toHaveCount(0);    // the one button that sends is Replace
  await page.getByTestId("pair-cancel").click();
  expect(await healthDeviceId(page)).toBe(first.deviceId);         // the frame, with the pairing it had
  declined.kill();
  await page.close();

  const second = await pairIn(fresh, uniqueName("second"));        // the question again, and Replace
  expect(second.deviceId).not.toBe(first.deviceId);
  // Read until it holds: Health shows the pairing before for a moment after its frame stands again.
  await expect.poll(() => healthDeviceId(second.page)).toBe(second.deviceId);
  await expect(second.page.getByTestId("freshness")).toHaveAttribute("data-state", "live");
});

// Pairs `page` by the link of a new pairing named `name`, as pairIn does as
// far as the terminal's yes: the link is opened, `button` is pressed, and the
// terminal's question is answered once its six digits are the page's. Nothing
// is pressed after that. The device is noted for `context`. Gives the device
// the terminal printed, and how many entries the browser's history held
// while the page showed the pairing screen with its code.
async function pairAndPressNothing(context: BrowserContext, page: Page, name: string, button: "pair-button" | "pair-replace"): Promise<{ deviceId: string; entries: number }> {
  const pairing = startPair(name);
  try {
    await page.goto(await pairing.link());
    await page.getByTestId(button).click();
    const code = await pairCode(page);
    expect(await pairing.shown(), "the terminal's comparison code is the page's").toBe(code);
    expect(new URL(page.url()).pathname, "the page's path while hera waits").toBe("/pair");
    const entries = await page.evaluate(() => history.length);
    const deviceId = await pairing.confirm();
    noteDevice(context, deviceId);
    return { deviceId, entries };
  } catch (error) {
    pairing.kill();
    throw error;
  }
}

// The page shows the stream with no press of anything: its rows under the
// Inbox's heading, at the stream's path with no fragment, in a history of
// `entries` entries, and no pairing screen.
async function showsTheStreamUnpressed(page: Page, entries: number): Promise<void> {
  await expect(page, "the page's address once its pairing completed").toHaveURL(/\/stream$/, { timeout: HERA_WAIT_MS });
  await expect(page.getByTestId("app")).toHaveAttribute("data-route", "stream");
  await expect(page.getByTestId("freshness")).toHaveAttribute("data-state", "live", { timeout: HERA_WAIT_MS });
  await expect(page.getByTestId("stream-title")).toHaveText(/^Inbox \d+/, { timeout: HERA_WAIT_MS });
  await expect(page.getByTestId("row").first(), "a row of the stream").toBeVisible({ timeout: HERA_WAIT_MS });
  for (const id of ["pair-code", "pair-button", "pair-replace", "pair-paste"]) await expect(page.getByTestId(id), id).toHaveCount(0);
  expect(new URL(page.url()).hash).toBe("");
  expect(await page.evaluate(() => history.length), "the entries of the history once the pairing completed").toBe(entries);
}

// A pairing that completes shows the inbox (the parity pass's Task 60; found
// on 2026-11-27 by a look at a demonstration gateway and by no test, since
// pairIn presses Health at once after the terminal's yes). The page stayed at
// `/pair`, which is no root's and draws no list: the navigation counted the
// Inbox's items and the first line read Live over an empty list, until John
// pressed Inbox. Here a device of the test's own pairs by its link, over the
// entry of the unpaired page before it, and presses nothing after the
// terminal's yes: the stream's rows stand, at the stream's path, in a history
// as long as it was on the pairing screen, so the pairing's entry was
// replaced and none was written. Back shows the entry before the link's, the
// paired page at `/` and no pairing screen, and Forward the entry that was
// the pairing's, which is the stream's and holds no code. And the same of a
// second link in that profile, which asks before it replaces: with Replace
// pressed and nothing after the terminal's yes, the stream again, in the
// entry that was the second pairing's, and the page is the second device.
test("aPairingThatCompletesShowsTheStreamInThePairingsEntry", async ({ fresh, guard }) => {
  const page = await fresh.newPage();
  await page.goto("/");
  await expect(page.getByTestId("unpaired")).toBeVisible();

  const first = await pairAndPressNothing(fresh, page, uniqueName("shows"), "pair-button");
  await showsTheStreamUnpressed(page, first.entries);

  // Back, to the entry before the link's: the page is loaded there, paired, and shows no pairing screen.
  await page.goBack();
  await expect(page.getByTestId("app")).toHaveAttribute("data-phase", "paired");
  expect([new URL(page.url()).pathname, new URL(page.url()).hash]).toEqual(["/", ""]);
  for (const id of ["pair-code", "pair-button", "pair-paste", "unpaired"]) await expect(page.getByTestId(id), id).toHaveCount(0);
  // Forward, to the entry that was the pairing's: it is the stream's.
  await page.goForward();
  await showsTheStreamUnpressed(page, first.entries);

  // A second link in the same profile asks before it replaces, and its completion shows the stream too.
  const second = await pairAndPressNothing(fresh, page, uniqueName("shows-again"), "pair-replace");
  expect(second.deviceId).not.toBe(first.deviceId);
  expect(second.entries, "the second link's entry is one more").toBe(first.entries + 1);
  await showsTheStreamUnpressed(page, second.entries);
  // Only now is anything pressed: Health, which reads the device the page runs as.
  await expect.poll(() => healthDeviceId(page), { timeout: HERA_WAIT_MS }).toBe(second.deviceId);
  await expect(page.getByTestId("freshness")).toHaveAttribute("data-state", "live", { timeout: HERA_WAIT_MS });
  // The refusals of the questions asked while hera waited, twice; once the page is live it is refused nothing.
  takeLines(guard, FORBIDDEN_LINE);
});

test("revocationAtTheTerminalWipesTheBrowser", async ({ fresh, guard }) => {
  const { page, deviceId } = await pairIn(fresh, uniqueName("revoked"));
  revoke(deviceId);
  await expect(page.getByTestId("unpaired")).toBeVisible({ timeout: HERA_WAIT_MS });
  // The page learned of it by hera's refusal of its next question, which the browser wrote down.
  expect(takeLines(guard, FORBIDDEN_LINE)).toBeGreaterThanOrEqual(1);
  const counts = await page.evaluate(async () => {
    const asked = <T>(request: IDBRequest<T>): Promise<T> => new Promise((found, failed) => {
      request.addEventListener("success", () => found(request.result));
      request.addEventListener("error", () => failed(request.error));
    });
    const db = await asked(indexedDB.open("inbox"));
    const counted: Record<string, number> = {};
    for (const name of Array.from(db.objectStoreNames)) counted[name] = await asked(db.transaction(name).objectStore(name).count());
    db.close();
    return counted;
  });
  expect(counts).toEqual(EMPTY_STORES);
});

test("aBrowserWithoutStorageSaysSo", async ({ fresh }) => {
  await fresh.addInitScript(() => {
    IDBFactory.prototype.open = () => {
      throw new DOMException("This browser gives the page no storage.", "SecurityError");
    };
  });
  const page = await fresh.newPage(), api: string[] = [];
  page.on("request", (r) => { if (new URL(r.url()).pathname.startsWith("/v1/")) api.push(r.url()); });
  await page.goto("/");
  await expect(page.getByTestId("storage-failed")).toHaveText("Store could not be read.");
  for (const id of ["app", "freshness", "unpaired", "pair-paste"]) await expect(page.getByTestId(id), id).toHaveCount(0);
  await expect(page.locator("body")).toHaveText("Store could not be read.");
  expect(api).toEqual([]);
});

test("theLayoutFollowsTheWidth", async ({ page }, info) => {
  await page.goto("/stream");
  const app = page.getByTestId("app");
  await expect(app).toHaveAttribute("data-layout", info.project.name.endsWith("phone") ? "one" : "three");
  await page.setViewportSize({ width: 800, height: 900 });
  await expect(app).toHaveAttribute("data-layout", "two");
  await expect(page.getByTestId("list")).toBeVisible();              // the frame stands, without its sidebar
  await expect(page.getByTestId("sidebar")).toHaveCount(0);
});

// The Agenda look's plan, stage 3: the layout is what the sheets' own two
// questions of the window's width answer, in em, so script and sheet change
// it at the same width whatever size of type a browser starts from. Here
// Chromium is told to start from 20 CSS pixels where it starts from 16, and
// the page is loaded so: a window 800 wide is then 40 em, under the 43.75 at
// which the list and the detail stand side by side, and both the root's
// word and the sheet's own rules say one column, where a count in pixels
// said two; the two columns come at 875, which is 43.75 em there. Only
// Chromium takes the size from a test (its own protocol). A size changed
// under an open page is followed at the page's next resize, not before: the
// engine tells of no changed answer until then.
test("theLayoutIsCountedInEmOfTheSizeOfTypeTheBrowserStartsFrom", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Chromium alone is told its default size of type by a test");
  const whole = page.viewportSize();
  if (whole === null) throw new Error("the project gives no viewport");
  const app = page.getByTestId("app");
  // What the sheet says of the layout: the navigation is a bar at the foot, a row, in one column, and a column at the side from two.
  const sheet = (): Promise<string> => page.locator(".nav").evaluate((nav) => getComputedStyle(nav).flexDirection);
  const session = await page.context().newCDPSession(page);
  try {
    await page.setViewportSize({ width: 800, height: whole.height });
    await page.goto("/stream");
    await expect(app).toHaveAttribute("data-layout", "two");
    expect(await sheet()).toBe("column");
    // Loaded at 20: one column, by script and by sheet, from the first drawing.
    await session.send("Page.setFontSizes", { fontSizes: { standard: 20 } });
    await page.reload();
    await expect(app).toBeVisible();
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe("20px");
    await expect(app).toHaveAttribute("data-layout", "one");
    expect(await sheet()).toBe("row");
    await page.setViewportSize({ width: 874, height: whole.height });
    await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(874);
    await expect(app).toHaveAttribute("data-layout", "one");
    await page.setViewportSize({ width: 875, height: whole.height });
    await expect(app).toHaveAttribute("data-layout", "two");
    expect(await sheet()).toBe("column");
    // Back at 16 under the open page, and a resize: 800 is two columns again.
    await session.send("Page.setFontSizes", { fontSizes: { standard: 16 } });
    await page.setViewportSize({ width: 800, height: whole.height });
    await expect(app).toHaveAttribute("data-layout", "two");
    await page.setViewportSize({ width: 699, height: whole.height });
    await expect(app).toHaveAttribute("data-layout", "one");
    expect(await sheet()).toBe("row");
  } finally {
    await session.send("Page.setFontSizes", { fontSizes: { standard: 16 } });
    await session.detach();
    await page.setViewportSize(whole);
  }
});

// Beyond the brief's list: the gap that theLayoutFollowsTheWidth found in
// WebKit, where a viewport set as soon as the layout showed was now and then
// told to the window before the page listened, and the layout stayed as it
// was first read. Here the window narrows at the moment the page has first
// drawn itself, which is always before it listens, and no listener is told:
// the browser's answers to the page's questions of the width (media queries
// in em, since the Agenda look's stage 3) are staged, a window 1,440 wide
// until the app is drawn and one 800 wide from then on, at 16 CSS pixels an
// em. The page asks again once it listens, and follows.
test("aWidthThatChangedBeforeThePageListenedIsFollowed", async ({ page }) => {
  await page.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    let width = 1440;
    const staged = (query: string): boolean | null => {
      const asked = /^\(min-width: ([\d.]+)em\)$/.exec(query);
      return asked === null ? null : width >= Number(asked[1]) * 16;
    };
    const quiet = (): void => undefined;
    window.matchMedia = (query: string): MediaQueryList => {
      if (staged(query) === null) return real(query);
      const answer = { media: query, onchange: null, addEventListener: quiet, removeEventListener: quiet, addListener: quiet, removeListener: quiet, dispatchEvent: () => false,
        get matches(): boolean { return staged(query) === true; } };
      return answer as unknown as MediaQueryList;
    };
    const drawn = new MutationObserver(() => {
      if (document.querySelector('[data-testid="app"]') === null) return;
      drawn.disconnect();
      width = 800;
    });
    drawn.observe(document, { childList: true, subtree: true });
  });
  await page.goto("/stream");
  await expect(page.getByTestId("app")).toHaveAttribute("data-layout", "two");
});

test("navigationPushesARouteAndKeepsNoWord", async ({ page, guard, browserName }) => {
  await page.goto("/stream");
  await page.evaluate(() => { Reflect.set(window, "inboxMark", "kept"); });
  await page.getByTestId("nav-settings").click();
  await expect(page).toHaveURL(/\/settings$/);
  expect(await page.evaluate(() => [Reflect.get(window, "inboxMark"), history.state])).toEqual(["kept", { v: 1 }]);  // no load
  await page.goBack();
  await expect(page).toHaveURL(/\/stream$/);
  // Settings was drawn once, with its one select, which WebKit reports.
  await takeSettingsReports(guard, browserName, 1);
});
