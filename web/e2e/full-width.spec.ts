// One pane over the list's column and the detail's both (John's word of
// 2026-12-06: "It looks like only the "Inbox" pane utilizes both vertical
// columns. Neither Read, Fleet, Health nor Settings seem to use it at all,
// so all of those should be able to use the full area without splitting the
// screen into two columns."; src/core/app/layout.ts, `fullPane`; base.css,
// `data-full`).
//
// Against the fixture fleet, on the worker's device but where a case says
// otherwise, in windows of 1,000, 1,280 and 1,728 wide: the desktop
// projects, since a phone has one column, which the last case shows as it
// was.
import type { Page } from "@playwright/test";
import { expect, LIVE_WAIT_MS, test } from "./fixtures";
import { openHealth, openHistory, openSettings, takeSettingsReports, toTheStream } from "./support/appPage";
import { ownDevice } from "./support/chat";
import { readEnv } from "./support/env";
import { openForm } from "./support/fleet";
import { openFleet, openSession, restoreFleet, sessionRow, setFleet } from "./support/fleetPage";
import { ACT_WAIT_MS, dump, FRAMES_MS, HOLD_S, itemWrites, letPass, member, middleOf, SETTLE_MS, stopClock } from "./support/page";

const DESKTOP_ONLY = "a phone has one column, which nothing here changes";
// How far an edge may stand from the edge it is held to, in CSS pixels.
const EDGE_PX = 1;
// The session whose detail is opened beside the Fleet's list.
const OPENED = "dev-running";
// The session the fleet is told to begin a turn of, and what its row then says.
const TURNED = "dev-idle";
// The session whose question stands open, with its options in its detail.
const ASKS = "dev-menu";
// How long a case on a device of its own may take.
const OWN_DEVICE_MS = 240_000;
// How long nothing is to be written after a press that is to write nothing.
const NOTHING_SENT_MS = 2_000;

// A box by its edges: left, right, top, bottom, in whole CSS pixels; null for a part that is not drawn.
type Box = [number, number, number, number] | null;
// Where the page's parts stand; what the root says; and the window's two measures.
interface Panes { full: string | null; window: [number, number]; nav: Box; side: Box; list: Box; detail: Box; band: Box; heading: Box; freshness: Box; detailBar: Box; detailScroll: Box; over: number }

function panesOf(page: Page): Promise<Panes> {
  return page.evaluate((): Panes => {
    const box = (el: Element | null): Box => {
      if (el === null) return null;
      const at = el.getBoundingClientRect();
      return at.width === 0 && at.height === 0 ? null : [Math.round(at.left), Math.round(at.right), Math.round(at.top), Math.round(at.bottom)];
    };
    const one = (id: string): Element | null => document.querySelector('[data-testid="' + id + '"]');
    const detail = one("detail");
    return { full: one("app")?.getAttribute("data-full") ?? null, window: [document.documentElement.clientWidth, document.documentElement.clientHeight], nav: box(document.querySelector(".app > .nav")),
      side: box(one("sidebar")), list: box(one("list")), detail: box(detail), band: box(one("foot-band")), heading: box(document.querySelector('[data-testid="list"] > .bar h1')),
      freshness: box(document.querySelector('[data-testid="list"] > [data-testid="freshness"]')), detailBar: box(detail?.querySelector(":scope > .bar") ?? null),
      detailScroll: box(detail?.querySelector(":scope > .scroll") ?? null), over: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  });
}

// What the page's database keeps of the navigation's choice (J102), in its store `settings`: the record's value, and undefined where there is none.
async function navKept(page: Page): Promise<unknown> {
  const records: unknown = member(member(JSON.parse(await dump(page)), "stores"), "settings");
  const list: unknown[] = Array.isArray(records) ? records : [];
  const found = list.find((one) => member(one, "key") === "nav-hidden");
  return found === undefined ? undefined : member(found, "value");
}

const near = (a: number | undefined, b: number | undefined): boolean => a !== undefined && b !== undefined && Math.abs(a - b) <= EDGE_PX;

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

// Read's list and the Fleet's with nothing open beside it stand from the
// navigation's end to the window's, over the foot band alone; Health and
// Settings stand so under their heading and the freshness line, which are
// one head across both columns; nothing scrolls sideways; the navigation's
// column stands where it stood on every root; the Inbox keeps its list and
// its detail side by side; and a session opened on the Fleet has the
// detail's column, the list its own again, as wide as the Inbox's, until he
// goes back.
test("readTheFleetHealthAndSettingsTakeBothColumnsAndTheInboxKeepsItsTwo", async ({ page, guard, browserName }, info) => {
  test.skip(info.project.name.endsWith("-phone"), DESKTOP_ONLY);
  const WINDOWS = [[1000, 800], [1280, 900], [1728, 1000]] as const;
  for (const [width, height] of WINDOWS) {
    await page.setViewportSize({ width, height });
    const at = String(width) + ": ";
    // The Inbox: its list and its detail, side by side from the window's top, as before.
    await openFleet(page);
    await toTheStream(page);
    const inbox = await panesOf(page);
    const start = inbox.list?.[0] ?? -1, listWide = (inbox.list?.[1] ?? 0) - start;
    expect(inbox.full, at + "the Inbox has two panes").toBeNull();
    expect([start > 0, near(inbox.list?.[1], inbox.detail?.[0]), near(inbox.detail?.[1], width), inbox.list?.[2], inbox.detail?.[2], near(inbox.list?.[3], height), near(inbox.detail?.[3], height)],
      at + "the Inbox's list and detail: " + JSON.stringify(inbox)).toEqual([true, true, true, 0, 0, true, true]);
    // What a full list holds: the list from the navigation's end to the window's, over the detail's band alone.
    const alone = (seen: Panes, name: string): void => {
      expect([seen.full, seen.over, seen.detailBar, seen.detailScroll], at + name + ": the list alone, and of the detail its band").toEqual(["list", 0, null, null]);
      expect([near(seen.list?.[0], start), near(seen.list?.[1], width), seen.list?.[2], near(seen.list?.[3], seen.detail?.[2])], at + name + ": the list across both columns, over the band: " + JSON.stringify(seen)).toEqual([true, true, 0, true]);
      expect([near(seen.detail?.[0], start), near(seen.detail?.[1], width), near(seen.detail?.[3], height), seen.band], at + name + ": the band across both columns, at the window's foot").toEqual([true, true, true, seen.detail]);
      expect([seen.nav, seen.side], at + name + ": the navigation's column stands where it stood").toEqual([inbox.nav, inbox.side]);
    };

    // The Fleet, nothing open.
    await page.getByTestId("nav-fleet").click();
    await expect(page.getByTestId("fleet-header")).toContainText("hera ");
    const fleet = await panesOf(page);
    alone(fleet, "the Fleet");
    // A session opened: its detail in the detail's column, and the list in its own, as wide as the Inbox's; back, and the list has both again.
    await openSession(page, OPENED);
    const opened = await panesOf(page);
    expect([opened.full, (opened.list?.[1] ?? 0) - (opened.list?.[0] ?? 0), near(opened.list?.[1], opened.detail?.[0]), near(opened.detail?.[1], width), opened.detail?.[2], opened.nav, opened.side],
      at + "a session's detail beside the Fleet's list").toEqual([null, listWide, true, true, 0, inbox.nav, inbox.side]);
    await page.goBack();
    await expect(page.getByTestId("session-detail")).toHaveCount(0);
    expect(await panesOf(page), at + "back, the Fleet's list stands alone again").toEqual(fleet);

    // Read.
    await openHistory(page);
    alone(await panesOf(page), "Read");

    // Health and Settings: the heading and the freshness line as one head across both columns, as tall as its two lines, and the detail under it to the window's foot.
    for (const [open, name] of [[openHealth, "Health"], [openSettings, "Settings"]] as const) {
      await open(page);
      const own = await panesOf(page);
      expect([own.full, own.over, own.detailBar], at + name + ": the detail alone, under the list's head").toEqual(["detail", 0, null]);
      expect([near(own.list?.[0], start), near(own.list?.[1], width), own.list?.[2], near(own.list?.[3], own.freshness?.[3]), near(own.heading?.[0], inbox.heading?.[0]), own.heading?.[2] === inbox.heading?.[2]],
        at + name + ": the head across both columns, as tall as its two lines: " + JSON.stringify(own)).toEqual([true, true, 0, true, true, true]);
      expect([near(own.detail?.[0], start), near(own.detail?.[1], width), near(own.detail?.[2], own.list?.[3]), near(own.detail?.[3], height), near(own.band?.[3], height)], at + name + ": the detail across both columns, under the head").toEqual([true, true, true, true, true]);
      expect([own.nav, own.side], at + name + ": the navigation's column stands where it stood").toEqual([inbox.nav, inbox.side]);
      await expect(page.getByTestId("list").locator(".bar h1"), at + name + "'s heading").toHaveText(name);
    }
    await toTheStream(page);
  }
  // Settings was drawn once in each window.
  await takeSettingsReports(guard, browserName, WINDOWS.length);
});

// With the navigation hidden (J102) the one pane has the whole window, on
// each of the four roots, and the two of the Inbox share it as they did. The
// control is the list's bar's on every root, and each root is reached with
// the navigation shown; the case leaves it shown.
test("withTheNavigationHiddenTheOnePaneHasTheWholeWindow", async ({ page, guard, browserName }, info) => {
  test.skip(info.project.name.endsWith("-phone"), DESKTOP_ONLY);
  const WINDOWS = [[1280, 900], [1728, 1000]] as const;
  const app = page.getByTestId("app"), toggle = page.getByTestId("nav-toggle");
  const hide = async (): Promise<Panes> => {
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await toggle.click();
    await expect(app).toHaveAttribute("data-nav", "hidden");
    await expect.poll(() => navKept(page), "the device's record of the choice").toBe(true);
    return panesOf(page);
  };
  // The device keeps no record of a navigation that is shown: the next page of the worker's profile is drawn with it.
  const show = async (): Promise<void> => {
    await toggle.click();
    await expect(app).not.toHaveAttribute("data-nav", "hidden");
    await expect.poll(() => navKept(page), "the device keeps no record of a navigation that is shown").toBeUndefined();
  };
  try {
    for (const [width, height] of WINDOWS) {
      await page.setViewportSize({ width, height });
      const at = String(width) + ": ";
      await openFleet(page);
      // The Inbox, hidden: its list from the window's start, its detail to the window's end.
      await toTheStream(page);
      const inbox = await hide();
      expect([inbox.full, inbox.nav, inbox.side, inbox.list?.[0], near(inbox.list?.[1], inbox.detail?.[0]), near(inbox.detail?.[1], width)], at + "the Inbox with no navigation").toEqual([null, null, null, 0, true, true]);
      await show();
      // The Fleet and Read: the list across the whole window, over the band.
      for (const [name, open] of [["the Fleet", () => page.getByTestId("nav-fleet").click()], ["Read", () => openHistory(page)]] as const) {
        await open();
        await expect(app, at + name).toHaveAttribute("data-full", "list");
        const seen = await hide();
        expect([seen.full, seen.nav, seen.side, seen.over, seen.list?.[0], near(seen.list?.[1], width), seen.list?.[2], near(seen.list?.[3], seen.detail?.[2]), seen.detail?.[0], near(seen.detail?.[1], width), near(seen.detail?.[3], height), seen.band],
          at + name + " with no navigation: " + JSON.stringify(seen)).toEqual(["list", null, null, 0, 0, true, 0, true, 0, true, true, seen.detail]);
        await show();
      }
      // Health and Settings: the head and the detail across the whole window.
      for (const [name, open] of [["Health", openHealth], ["Settings", openSettings]] as const) {
        await open(page);
        const seen = await hide();
        expect([seen.full, seen.nav, seen.side, seen.over, seen.list?.[0], near(seen.list?.[1], width), seen.list?.[2], near(seen.list?.[3], seen.freshness?.[3]), seen.detail?.[0], near(seen.detail?.[1], width), near(seen.detail?.[2], seen.list?.[3]),
          near(seen.detail?.[3], height)], at + name + " with no navigation: " + JSON.stringify(seen)).toEqual(["detail", null, null, 0, 0, true, 0, true, 0, true, true, true]);
        await show();
      }
      await toTheStream(page);
    }
  } finally {
    if ((await toggle.count()) === 1 && (await toggle.getAttribute("aria-pressed")) === "false") await toggle.click();
  }
  await takeSettingsReports(guard, browserName, WINDOWS.length);
});

// What hera sends changes no pane's width (J117). With the Fleet's list
// across both columns, a session of the fixture fleet begins a turn: its row
// says so, and the list, the band and the navigation stand where they
// stood. With a session's detail open beside the list, the fleet is put back:
// the row says so, and the list and the detail stand where they stood. Only
// his opening and his going back changed a width.
test("whatHeraSendsChangesNoPanesWidth", async ({ page }, info) => {
  test.skip(info.project.name.endsWith("-phone"), DESKTOP_ONLY);
  await page.setViewportSize({ width: 1728, height: 1000 });
  restoreFleet();
  try {
    await openFleet(page);
    const word = sessionRow(page, TURNED).getByTestId("session-word");
    await expect(word).toHaveText("Idle", { timeout: LIVE_WAIT_MS });
    const alone = await panesOf(page);
    expect(alone.full).toBe("list");
    setFleet([TURNED, "status=running", "substate=running"]);
    await expect(word, "hera's word of the session's turn").toHaveText("Working", { timeout: LIVE_WAIT_MS });
    expect(await panesOf(page), "the panes, the session at work").toEqual(alone);

    await openSession(page, OPENED);
    const beside = await panesOf(page);
    expect([beside.full, near(beside.list?.[1], beside.detail?.[0])]).toEqual([null, true]);
    restoreFleet();
    await expect(word, "hera's word of the session at rest").toHaveText("Idle", { timeout: LIVE_WAIT_MS });
    expect(await panesOf(page), "the panes beside a detail, the session at rest again").toEqual(beside);
    await page.goBack();
    await expect(page.getByTestId("session-detail")).toHaveCount(0);
    expect(await panesOf(page), "back, the list alone as it stood").toEqual(alone);
  } finally {
    restoreFleet();
  }
});

// The detail that his press on a wide row brings under his pointer takes no
// second press (J117; the detail's one clock, src/core/side/panels.ts). At
// 1,728 wide the Fleet's row of a session that asks is pressed at a point
// four fifths along it, which lies in the detail's column: the session's
// detail comes there, under the pointer, with the options of its open
// question; under the page's stopped clock each is drawn waiting, and a
// press at each one's own point writes nothing; once the settle time was
// let pass each takes a press, and none was made. On a device of the test's
// own, whose clock is the test's.
test("theDetailThatAPressOnAWideRowBringsUnderThePointerWaitsItsSettleTime", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), DESKTOP_ONLY);
  test.setTimeout(OWN_DEVICE_MS);
  await fresh.clock.install();
  openForm(ASKS);
  const { page, seen } = await ownDevice(fresh, HOLD_S);
  await page.setViewportSize({ width: 1728, height: 1000 });
  await openFleet(page, HOLD_S);
  const control = sessionRow(page, ASKS).getByTestId("row-open");
  await expect(control).toBeVisible();
  await control.scrollIntoViewIfNeeded();
  const row = await control.boundingBox();
  if (row === null) throw new Error("the row's control is not drawn");
  const at = { x: row.x + row.width * 0.8, y: row.y + row.height / 2 };
  await stopClock(page);
  await page.mouse.click(at.x, at.y);
  await letPass(page, FRAMES_MS);
  const detail = page.getByTestId("session-detail"), options = detail.locator('[data-testid="detail-panel"] [data-testid="option"]');
  await expect(detail).toBeVisible({ timeout: ACT_WAIT_MS });
  await expect(options.first()).toBeVisible({ timeout: ACT_WAIT_MS });
  // The point he pressed lies in the detail's pane now, and no longer in the list's.
  const pane = await page.getByTestId("detail").boundingBox(), list = await page.getByTestId("list").boundingBox();
  expect([pane !== null && at.x > pane.x && at.x < pane.x + pane.width, list !== null && at.x > list.x + list.width], "the pointer stands in the detail's column, past the list's").toEqual([true, true]);
  const count = await options.count();
  expect(count, "the options of the open question").toBeGreaterThan(0);
  for (let i = 0; i < count; i += 1) {
    await expect(options.nth(i), "option " + String(i) + ", inside the wait").toBeDisabled();
    await expect(options.nth(i), "option " + String(i) + ", inside the wait").toHaveAttribute("aria-busy", "true");
    const middle = await middleOf(options.nth(i));
    await page.mouse.click(middle.x, middle.y);
  }
  // And a second press where the first was made.
  await page.mouse.click(at.x, at.y);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(itemWrites(seen), "the presses inside the wait of the detail's coming").toEqual([]);
  await expect(detail, "the detail stands").toBeVisible();
  await letPass(page, SETTLE_MS);
  for (let i = 0; i < count; i += 1) await expect(options.nth(i), "option " + String(i) + ", the wait over").toBeEnabled();
  expect(itemWrites(seen), "nothing was written to any item").toEqual([]);
});

// A phone is as it was: one pane, the window's width, on every root and on
// a session's detail, and the root says nothing of a full pane.
test("aPhoneHasItsOnePaneAsBefore", async ({ page, guard, browserName }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: one column");
  const panes = (): Promise<{ full: string | null; layout: string | null; cols: [string, number, number][]; window: number }> => page.evaluate(() => ({
    full: document.querySelector('[data-testid="app"]')?.getAttribute("data-full") ?? null, layout: document.querySelector('[data-testid="app"]')?.getAttribute("data-layout") ?? null,
    cols: [...document.querySelectorAll(".app > .col")].map((col): [string, number, number] => [col.getAttribute("data-testid") ?? "", Math.round(col.getBoundingClientRect().left), Math.round(col.getBoundingClientRect().right)]),
    window: document.documentElement.clientWidth }));
  const one = async (name: string, which: string): Promise<void> => {
    const seen = await panes();
    expect(seen, name).toEqual({ full: null, layout: "one", cols: [[which, 0, seen.window]], window: seen.window });
  };
  await openFleet(page);
  await one("the Fleet", "list");
  await openSession(page, OPENED);
  await one("a session's detail", "detail");
  await page.getByTestId("detail-back").click();
  await toTheStream(page);
  await one("the Inbox", "list");
  await openHistory(page);
  await one("Read", "list");
  await openHealth(page);
  await one("Health", "detail");
  await openSettings(page);
  await one("Settings", "detail");
  await toTheStream(page);
  await takeSettingsReports(guard, browserName, 1);
});
