// The fades (John's ruling J114 of 2026-12-02: "Sheets and menus fade in
// instead of flashing on"; the look's base.css, under `.sheet::backdrop`). A
// sheet, its scrim and a menu come over the cross-fade's time from nothing,
// their opacity alone, for a reader who has not asked for less motion. The
// coming is the one thing that fades: the starting style a fade begins from
// is an element's first drawing's alone, so a sheet or a menu that the page
// draws again while it stands, the same element, must not fade again; an
// element that the page made anew at such a drawing would.
//
// So the one case here holds three things, in every project. A menu and a
// sheet each fade once as they come: one opacity transition starts on a
// menu, and two on a sheet, its own and its scrim's, which the engines tell
// on the dialog. Each is then drawn again while it stands, by what the page
// itself does, a notice of the fleet's that comes and one that ends, hera's
// own words for the item, the seconds of the freshness line, and for the
// sheet the typing that brings its refusal line: it is the element it was,
// and no transition has started on it since. And under reduced motion
// neither fades: each is at its full strength in the frame it is seen in,
// and no transition starts at all.
//
// The item is dev-menu's question, whose form the test opens as the other
// specs do and answers nothing of; the notice is the test's own and is
// ended in a `finally`; and the words typed into the Reply sheet are never
// sent.
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { noNotice, noticeRow, raiseNotice } from "./support/appPage";
import { openForm, scan } from "./support/fleet";
import { uniqueName } from "./support/gateway";
import { open, openStream, question, ROW_WAIT_MS } from "./support/page";

// The name, on a page's window, of the list of the fades seen, and on an element, of the mark by which it is known again.
const FADES = "inboxE2eFades", MARK = "inboxE2eSameElement";
// How long a drawing that nothing on the page shows is given to reach it: on a phone the list is not drawn under an item.
const UNSEEN_MS = 4_000;

// From now on, every transition of the opacity that starts on a sheet or on a menu of `page`, as `sheet` or `menu`, in
// order. A sheet's scrim is its dialog's backdrop, and an engine tells its transition on the dialog.
async function watchFades(page: Page): Promise<void> {
  await page.evaluate((name) => {
    const seen: string[] = [];
    Reflect.set(window, name, seen);
    document.addEventListener("transitionrun", (event) => {
      const target = event.target;
      if (!(target instanceof Element) || event.propertyName !== "opacity") return;
      if (target.matches(".sheet")) seen.push("sheet");
      else if (target.matches(".menu")) seen.push("menu");
    }, true);
  }, FADES);
}

function fades(page: Page): Promise<string[]> {
  return page.evaluate((name) => {
    const seen: unknown = Reflect.get(window, name);
    return Array.isArray(seen) ? seen.map(String) : [];
  }, FADES);
}

// The one element of `selector` marked, and whether the one that stands there now is that element.
async function markElement(page: Page, selector: string): Promise<void> {
  await page.locator(selector).evaluate((element, name) => { Reflect.set(element, name, true); }, MARK);
}
function sameElement(page: Page, selector: string): Promise<boolean> {
  return page.locator(selector).evaluate((element, name) => Reflect.get(element, name) === true, MARK);
}

test("aSheetAndAMenuFadeInOnceAndNotAgainWhileTheyStand", async ({ page }, info) => {
  const phone = info.project.name.endsWith("-phone");
  const reason = uniqueName("fade");
  openForm("dev-menu");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await openStream(page);
  await open(page, question(page, "dev-menu"));
  await watchFades(page);
  const barMenu = ".item > .bar > .menu", sheet = '.sheet[data-sheet="reply"]';
  try {
    // A menu: the item's own, from its bar. It fades once as it comes, to its full strength.
    await page.getByTestId("item-menu").click();
    await expect(page.locator(barMenu)).toBeVisible();
    await expect(page.locator(barMenu)).toHaveCSS("opacity", "1");
    expect(await fades(page), "the menu's coming").toEqual(["menu"]);
    await markElement(page, barMenu);
    // The page is drawn again under it: a notice of the fleet's comes, and its row with it where the list is shown.
    raiseNotice(reason);
    if (phone) await page.waitForTimeout(UNSEEN_MS);
    else await expect(noticeRow(page, reason)).toBeVisible({ timeout: ROW_WAIT_MS });
    await expect(page.locator(barMenu)).toBeVisible();
    expect([await sameElement(page, barMenu), await fades(page)], "the menu, drawn again while it stands").toEqual([true, ["menu"]]);
    await page.keyboard.press("Escape");
    await expect(page.locator(barMenu)).toHaveCount(0);
    expect(await fades(page), "a menu that goes fades nothing").toEqual(["menu"]);

    // A sheet: the item's Reply. It and its scrim fade once as they come.
    await page.getByTestId("escape-reply").click();
    await expect(page.locator(sheet)).toBeVisible();
    await expect(page.locator(sheet)).toHaveCSS("opacity", "1");
    expect(await fades(page), "the sheet's coming, and its scrim's").toEqual(["menu", "sheet", "sheet"]);
    await markElement(page, sheet);
    // It is drawn again while it stands: by the typing, whose second line brings the sheet's own refusal, and by the notice's end.
    await page.getByTestId("sheet-text").fill("One line of the fade's case.");
    await page.getByTestId("sheet-text").fill("One line of the fade's case.\nAnd a second, which a reply may not have.");
    noNotice();
    scan();
    if (phone) await page.waitForTimeout(UNSEEN_MS);
    else await expect(noticeRow(page, reason)).toHaveCount(0, { timeout: ROW_WAIT_MS });
    await expect(page.locator(sheet)).toBeVisible();
    expect([await sameElement(page, sheet), await fades(page), await page.locator(sheet).evaluate((element) => getComputedStyle(element).opacity)],
      "the sheet, drawn again while it stands").toEqual([true, ["menu", "sheet", "sheet"], "1"]);
    await page.getByTestId("sheet-close").click();
    await expect(page.locator(sheet)).toHaveCount(0);
    expect(await fades(page), "a sheet that goes fades nothing").toEqual(["menu", "sheet", "sheet"]);

    // For a reader who asked for less motion neither fades: each is whole in the frame it is seen in, and no transition starts.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.getByTestId("item-menu").click();
    expect(await page.locator(barMenu).evaluate((element) => getComputedStyle(element).opacity), "the menu under reduced motion").toBe("1");
    await page.keyboard.press("Escape");
    await expect(page.locator(barMenu)).toHaveCount(0);
    await page.getByTestId("escape-reply").click();
    expect(await page.locator(sheet).evaluate((element) => getComputedStyle(element).opacity), "the sheet under reduced motion").toBe("1");
    await page.getByTestId("sheet-close").click();
    await expect(page.locator(sheet)).toHaveCount(0);
    expect(await fades(page), "under reduced motion nothing fades").toEqual(["menu", "sheet", "sheet"]);
  } finally {
    noNotice();
  }
});
