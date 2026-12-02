// The navigation at the page's side, hidden and shown (J102, the owner's
// ruling of 2026-12-02: "make it so that I can collapse that leftmost pane
// and then just have two panes: the inbox on the left and the selected item
// on the right"), in a browser: what the sheet's grid and the device's
// record come to together, which no unit test reads.
//
// One control at the head of the list, beside the heading that says which
// root is shown, hides the navigation's whole column: the sidebar at 1,440
// wide, the rail at 800. The list then begins at the window's edge, as wide
// as it was, and the detail takes the rest, so that the two fill the
// window. The choice is the device's: a page loaded again is drawn without
// the navigation from its first drawing, and the same control shows it
// again, which a load keeps too. On a phone there is no such control, and
// the bar at the foot stands whatever the device keeps.
//
// The choice is kept in the worker's own profile, which the other specs of
// the project use after this one: each case leaves the navigation shown.
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { dump, member, openStream } from "./support/page";

interface Box { x: number; y: number; width: number; height: number }

// How far two edges may stand apart and still be the same edge: half a CSS pixel.
const SAME_PX = 0.5;

// The boxes of the list's pane and of the detail's, and the window's width.
async function panes(page: Page): Promise<{ list: Box; detail: Box; window: number }> {
  const list = await page.getByTestId("list").boundingBox(), detail = await page.getByTestId("detail").boundingBox();
  if (list === null || detail === null) throw new Error("the list and the detail are not both drawn");
  return { list, detail, window: await page.evaluate(() => window.innerWidth) };
}

// What the page's database keeps of the choice, in its store `settings`: the record's value, and undefined where there is none.
async function kept(page: Page): Promise<unknown> {
  const records: unknown = member(member(JSON.parse(await dump(page)), "stores"), "settings");
  if (!Array.isArray(records)) throw new Error("the dump names no store settings");
  const list: unknown[] = records;
  const found = list.find((one) => member(one, "key") === "nav-hidden");
  return found === undefined ? undefined : member(found, "value");
}

// The navigation is shown again where a case left it hidden.
async function shownAgain(page: Page): Promise<void> {
  const toggle = page.getByTestId("nav-toggle");
  if ((await toggle.count()) === 1 && (await toggle.getAttribute("aria-pressed")) === "false") await toggle.click();
}

test("theNavigationIsHiddenShownAndRememberedFromTheListsHead", async ({ page }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: the navigation stands at the page's side");
  await openStream(page);
  const app = page.getByTestId("app"), nav = page.getByTestId("nav"), toggle = page.getByTestId("nav-toggle"), heading = page.getByTestId("stream-title");
  try {
    // As the page stands: the navigation at the side, the control at the end of the list's bar, saying that it is shown.
    await expect(nav).toBeVisible();
    await expect(toggle).toHaveCount(1);
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect(toggle).toHaveAccessibleName("Sidebar");
    expect(await page.getByTestId("list").locator(".bar").getByTestId("nav-toggle").count(), "the control stands in the list's bar").toBe(1);
    const shown = await panes(page);
    expect(shown.list.x, "with the navigation shown the list begins after it").toBeGreaterThan(40);

    // Hidden: no navigation and no pane under it is drawn; the list begins at the window's edge, as wide as it was,
    // the detail begins where the list ends and ends at the window's edge. The heading still says which root is shown.
    await toggle.click();
    await expect(app).toHaveAttribute("data-nav", "hidden");
    await expect(nav).toBeHidden();
    await expect(page.getByTestId("sidebar")).toBeHidden();
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    const hidden = await panes(page);
    expect(Math.abs(hidden.list.x), "the list begins at the window's edge").toBeLessThanOrEqual(SAME_PX);
    expect(Math.abs(hidden.list.width - shown.list.width), "the list is as wide as it was").toBeLessThanOrEqual(SAME_PX);
    expect(Math.abs(hidden.detail.x - (hidden.list.x + hidden.list.width)), "the detail begins where the list ends").toBeLessThanOrEqual(SAME_PX);
    expect(Math.abs(hidden.detail.x + hidden.detail.width - hidden.window), "the two fill the window").toBeLessThanOrEqual(SAME_PX);
    expect(hidden.detail.width, "the detail took the navigation's room").toBeGreaterThan(shown.detail.width + 40);
    await expect(heading).toContainText("Inbox");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "the page scrolls nowhere sideways").toBe(true);

    // Loaded again: the device kept the choice, and the page is drawn without the navigation.
    await expect.poll(() => kept(page), "the device's record of the choice").toBe(true);
    await page.reload();
    await expect(app).toHaveAttribute("data-phase", "paired");
    await expect(app).toHaveAttribute("data-nav", "hidden");
    await expect(nav).toBeHidden();
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    const reloaded = await panes(page);
    expect([Math.round(reloaded.list.x), Math.round(reloaded.detail.x + reloaded.detail.width)], "the two panes after a load").toEqual([0, reloaded.window]);

    // At 800 wide the navigation is a rail, and the one choice hides it as well: the same control, the same two panes.
    const size = page.viewportSize();
    if (size === null) throw new Error("the page has no viewport");
    await page.setViewportSize({ width: 800, height: size.height });
    await expect(app).toHaveAttribute("data-layout", "two");
    await expect(nav).toBeHidden();
    const narrow = await panes(page);
    expect([Math.round(narrow.list.x), Math.round(narrow.detail.x + narrow.detail.width)], "the two panes at 800 wide").toEqual([0, 800]);
    // Under 700 the navigation is the bar at the foot, whatever the device keeps, and no control is drawn.
    await page.setViewportSize({ width: 600, height: size.height });
    await expect(app).toHaveAttribute("data-layout", "one");
    await expect(nav).toBeVisible();
    await expect(toggle).toHaveCount(0);
    await expect(app).not.toHaveAttribute("data-nav", "hidden");
    await page.setViewportSize(size);
    await expect(app).toHaveAttribute("data-layout", "three");
    await expect(nav).toBeHidden();

    // Shown again by the same control: the panes stand where they stood, every root's entry is there, and a load keeps that too.
    await toggle.click();
    await expect(nav).toBeVisible();
    await expect(app).not.toHaveAttribute("data-nav", "hidden");
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    const again = await panes(page);
    expect([again.list, again.detail].map((box) => [Math.round(box.x), Math.round(box.width)]), "the panes with the navigation shown again")
      .toEqual([shown.list, shown.detail].map((box) => [Math.round(box.x), Math.round(box.width)]));
    for (const root of ["stream", "history", "fleet", "health", "settings"]) await expect(page.getByTestId("nav-" + root)).toBeVisible();
    await expect.poll(() => kept(page), "the device keeps no record of a navigation that is shown").toBeUndefined();
    await page.reload();
    await expect(app).toHaveAttribute("data-phase", "paired");
    await expect(nav).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
  } finally {
    await shownAgain(page);
  }
});

test("onAPhoneTheNavigationStandsAtTheFootAndHasNoSuchControl", async ({ page }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: one column");
  await openStream(page);
  await expect(page.getByTestId("nav")).toBeVisible();
  await expect(page.getByTestId("nav-toggle")).toHaveCount(0);
  await expect(page.getByTestId("app")).not.toHaveAttribute("data-nav", "hidden");
});
