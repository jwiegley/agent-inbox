// One pane over the list's column and the detail's both (John's word of
// 2026-12-06: "It looks like only the "Inbox" pane utilizes both vertical
// columns. Neither Read, Fleet, Health nor Settings seem to use it at all,
// so all of those should be able to use the full area without splitting the
// screen into two columns."; src/core/app/layout.ts, `fullPane`; base.css,
// `data-full`).
//
// Against the fixture fleet, on the worker's device, in windows of 1,000,
// 1,280 and 1,728 wide: the desktop projects, since a phone has one column
// and nothing here changes it.
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { openHealth, openHistory, openSettings, takeSettingsReports, toTheStream } from "./support/appPage";
import { readEnv } from "./support/env";
import { openFleet, openSession } from "./support/fleetPage";

const DESKTOP_ONLY = "a phone has one column, which nothing here changes";
// How far an edge may stand from the edge it is held to, in CSS pixels.
const EDGE_PX = 1;
// The session whose detail is opened beside the Fleet's list.
const OPENED = "dev-running";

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
