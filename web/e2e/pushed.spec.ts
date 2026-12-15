// An item's page on a phone (John's ruling J116 of 2026-12-02: "On an item
// page the tab bar is not drawn (Back returns to the list, where it is) and
// the freshness state moves into the top bar as a dot and a word"; the
// polish wave's audit 3, row 4). In one column the item's own page and a
// chat's have no navigation under them and no room for the freshness line
// under their bar: the line's dot and its first word stand in the bar's end,
// the control that opens Health still, under the whole line as its name.
// Wider, beside a list, nothing of it applies.
//
// What the ruling takes away is constant for each screen, so nothing may
// move while an item is on screen. The first case holds that at a phone's
// width: every part of the item's bar and the foot band stand where they
// stood, of the size they had, while the line counts its seconds, when an
// answer brings the next item, while hera holds that answer and once it is
// recorded; and back on the list every part of the list's frame, the
// navigation among them, is where it was before the item was opened. What
// differs between the two screens is what the ruling removes and what
// follows from it: the item's page has no navigation and no room for the
// line, its scroller begins under its bar, and its foot band, of the height
// it has on the list (J95), stands at the page's foot, lower than the
// list's by the navigation's height exactly.
//
// No page is left without a way back to the navigation: the item's page and
// the chat's each have Back in their bar, which the cases press; and a
// screen pushed over an item, the session's pane here, is the screen every
// other route draws, with the navigation under it and the whole line under
// its bar.
//
// The bar's room, measured: beside Back and five controls at a phone's
// width of 390, the box of the item's place in the stream holds a place
// with two digits each side of its `of`, live and offline, and the bar's
// parts stand where they stood when the line's word changes.
//
// The run has one fleet, which the projects use one after another: each
// test that needs a question asks for it first (`openForm`). The first case
// answers dev-menu's question, as item.spec.ts does; the others write
// nothing but the chat hera opens for dev-steward's session.
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { readEnv } from "./support/env";
import { openForm, paneText, STEWARD_QUESTION } from "./support/fleet";
import {
  backToTheStream, FRAMES_MS, goOffline, goOnline, listedIds, nextOf, onlyQuestions, openByLink, openItem, openStream, question, RECORDED_WAIT_MS, ROW_WAIT_MS, takeCutLines, takeSelectReports, WRITE_WAIT_MS,
} from "./support/page";

interface Box { x: number; y: number; width: number; height: number }

// How far a box may stand from where it stood and count as still: a box's edges fall between pixels.
const SAME_PX = 0.5;
// A control's least size each way, in CSS pixels (2.75rem).
const CONTROL_PX = 44;
// The line as it reads live, from its beginning; and its word.
const LIVE_LINE = /^Live \u00B7 synced \d+ s ago/;
// How long the line is watched for its seconds to count on.
const COUNTS_MS = 5_000;
// The inset a test stands in for a home indicator's, far larger than any device's; and by how much it makes the window shorter for a moment, in CSS pixels.
const STOOD_IN_INSET = "400px";
const NUDGE_PX = 8;
// A place in the stream with two digits each side of its `of`. The place's digits are of one width (`num`), so it is as wide as any such place.
const TWO_DIGITS = "88 of 88";

// The parts of the list's frame in one column, and of an item's page: each by a name that says which it is. The
// item's own scroller and panel are no part of the second: they are another item's after an answer.
const LIST_PARTS: Readonly<Record<string, string>> = {
  "the list's bar": ".col--list > .bar", "the freshness line": ".col--list > .freshness", "the list's scroller": ".col--list > .scroll", "the foot band": ".foot-band",
  "the navigation": ".app > .nav", "the navigation's first entry": '[data-testid="nav-stream"]', "the navigation's last entry": '[data-testid="nav-settings"]',
};
const ITEM_PARTS: Readonly<Record<string, string>> = {
  "the bar": ".item > .bar", "Back": '[data-testid="item-back"]', "the item's place": '[data-testid="item-position"]', "the line's dot and word": '.item > .bar [data-testid="freshness"]',
  "the pane's button": '[data-testid="item-pane"]', "the up chevron": '[data-testid="item-prev"]', "the down chevron": '[data-testid="item-next"]', "More": '[data-testid="item-menu"]',
  "the foot band": ".foot-band",
};

// The box of each of `parts` that is drawn, in the window's own coordinates, by its name; a part that has no box is left out.
function boxesOf(page: Page, parts: Readonly<Record<string, string>>): Promise<Record<string, Box>> {
  return page.evaluate((named) => {
    const boxes: Record<string, { x: number; y: number; width: number; height: number }> = {};
    for (const [name, selector] of Object.entries(named)) {
      const box = document.querySelector(selector)?.getBoundingClientRect();
      if (box !== undefined && (box.width > 0 || box.height > 0)) boxes[name] = { x: box.left, y: box.top, width: box.width, height: box.height };
    }
    return boxes;
  }, parts);
}

// Every box of `before` stands in `now` where it stood, of the size it had: the names of those that do not.
function moved(before: Record<string, Box>, now: Record<string, Box>): string[] {
  const off: string[] = [];
  for (const [name, was] of Object.entries(before)) {
    const is = now[name];
    if (is === undefined) off.push(name + ": gone");
    else if ((["x", "y", "width", "height"] as const).some((side) => Math.abs(is[side] - was[side]) > SAME_PX)) off.push(name + ": " + JSON.stringify(was) + " -> " + JSON.stringify(is));
  }
  return off;
}

// Whether the words of the item's place in the stream are drawn whole: cut, its box scrolls.
function placeWhole(page: Page): Promise<boolean> {
  return page.getByTestId("item-position").evaluate((place) => place.scrollWidth <= place.clientWidth);
}

// Whether the box of the item's place has room for `words`, a place the fixture's short stream never comes to: the words are put in the place's own element, measured
// there as its own are, and its own put back, within one task of the page, which draws nothing between.
function roomFor(page: Page, words: string): Promise<boolean> {
  return page.getByTestId("item-position").evaluate((place, shown) => {
    const own = place.textContent;
    place.textContent = shown;
    const whole = place.scrollWidth <= place.clientWidth;
    place.textContent = own;
    return whole;
  }, words);
}

// What the root says of the page in front, and what stands of the navigation and of the line.
async function pushedPage(page: Page, what: string): Promise<void> {
  await expect(page.getByTestId("app"), what + ": the root says an item's page is in front").toHaveAttribute("data-pushed", "true");
  await expect(page.getByTestId("nav"), what + ": the navigation is in the page").toHaveCount(1);
  await expect(page.getByTestId("nav"), what + ": and is not drawn").toBeHidden();
  await expect(page.locator(".freshness-room"), what + ": no room for the line under the bar").toHaveCount(0);
  await expect(page.getByTestId("freshness"), what + ": the line stands once, in the bar").toHaveCount(1);
}
async function rootPage(page: Page, what: string): Promise<void> {
  await expect(page.getByTestId("app"), what + ": the root says no item's page is in front").not.toHaveAttribute("data-pushed", "true");
  await expect(page.getByTestId("nav"), what + ": the navigation is drawn").toBeVisible();
  await expect(page.getByTestId("freshness"), what + ": the line stands once").toHaveCount(1);
  await expect(page.getByTestId("freshness"), what + ": whole").toHaveText(LIVE_LINE);
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("onAPhoneAnItemsPageHasNoTabBarAndNothingMovesWhileItStands", async ({ page, guard, browserName }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: one column");
  openForm("dev-menu");
  openForm("dev-permission");
  await openStream(page);
  await expect(question(page, "dev-menu")).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(question(page, "dev-permission")).toBeVisible({ timeout: ROW_WAIT_MS });
  // The pass walks the list under its filter, here the questions alone, so that the item an answer goes on to is a question's too.
  await onlyQuestions(page);
  const rows = await listedIds(page);
  const high = page.viewportSize()?.height ?? 0;

  // The list's page: the navigation at its foot, the band over it, and the line whole under the bar, the control that opens Health.
  await rootPage(page, "the list");
  const list = await boxesOf(page, LIST_PARTS);
  expect(Object.keys(list), "the parts of the list's frame").toEqual(Object.keys(LIST_PARTS));
  const line = page.getByTestId("freshness");
  await expect(line).toHaveAttribute("href", "/health");
  expect(await line.getAttribute("aria-label"), "the whole line is named by its own words").toBeNull();
  expect(list["the navigation"]!.y + list["the navigation"]!.height, "the navigation ends at the page's foot").toBeCloseTo(high, 0);
  expect(list["the foot band"]!.y + list["the foot band"]!.height, "the band stands on the navigation").toBeCloseTo(list["the navigation"]!.y, 0);

  // The item's page.
  const id = await openItem(page, "dev-menu");
  const follows = nextOf(rows, id);
  expect(follows, "the list holds another question: " + rows.join(" ")).not.toBeNull();
  await pushedPage(page, "the item");
  const status = page.locator(".item > .bar > .bar-actions > :first-child");
  await expect(status, "the line's dot and word are the first of the bar's actions").toHaveAttribute("data-testid", "freshness");
  await expect(status).toHaveClass("freshness freshness--bar");
  await expect(status).toHaveAttribute("data-state", "live");
  await expect(status).toHaveAttribute("href", "/health");
  await expect(status, "of the line, its first word").toHaveText("Live");
  await expect(status.locator(".freshness-dot")).toHaveCount(1);
  await expect(status, "under the whole line as its name").toHaveAttribute("aria-label", LIVE_LINE);
  await expect(page.getByRole("link", { name: LIVE_LINE }), "the one link of that name").toHaveCount(1);
  const item = await boxesOf(page, ITEM_PARTS);
  expect(Object.keys(item), "the parts of the item's page").toEqual(Object.keys(ITEM_PARTS));
  const dot = item["the line's dot and word"]!, bar = item["the bar"]!, band = item["the foot band"]!;
  expect([dot.width, dot.height >= CONTROL_PX], "a control's least size each way, and no wider").toEqual([CONTROL_PX, true]);
  expect(await placeWhole(page), "the item's place in the stream is drawn whole").toBe(true);
  // What stands where the list's did: the bar. What the ruling takes away: the navigation, and so the band stands at the foot, lower by the navigation's height and no taller.
  expect([bar.x, bar.y, bar.width, bar.height], "the bar stands where the list's stood").toEqual([list["the list's bar"]!.x, list["the list's bar"]!.y, list["the list's bar"]!.width, list["the list's bar"]!.height]);
  expect([band.x, band.width, band.height], "the band is as wide and as high as on the list").toEqual([list["the foot band"]!.x, list["the foot band"]!.width, list["the foot band"]!.height]);
  expect(band.y - list["the foot band"]!.y, "and stands lower by the navigation's height").toBeCloseTo(list["the navigation"]!.height, 0);
  expect(band.y + band.height, "at the page's foot").toBeCloseTo(high, 0);
  // Right under the bar stands the title with its metadata, under it the panel with the answers, and under the panel what scrolls (J124, John's word of
  // 2026-12-03: "Title, Metadata, Buttons, Description"; the scroller began under the bar until then).
  const under = await page.getByTestId("item").evaluate((root) => {
    const box = (part: string): DOMRect | undefined => root.querySelector(":scope > " + part)?.getBoundingClientRect();
    const top = box(".item-top"), panel = box(".panel"), scroller = box(".item-scroll");
    return { titleTop: top?.top ?? -1, titleFoot: top?.bottom ?? -1, panelTop: panel?.top ?? -2, panelFoot: panel?.bottom ?? -2, scrollerTop: scroller?.top ?? -3 };
  });
  expect(under.titleTop, "the item's title begins under the bar").toBeCloseTo(bar.y + bar.height, 0);
  expect(under.panelTop, "its panel begins under the title").toBeCloseTo(under.titleFoot, 0);
  expect(under.scrollerTop, "and its scroller begins under the panel").toBeCloseTo(under.panelFoot, 0);

  // Nothing moves while he reads: the line counts its seconds on, in its name, and every part stands.
  const named = await status.getAttribute("aria-label");
  await expect.poll(() => status.getAttribute("aria-label"), { message: "the line counts on", timeout: COUNTS_MS }).not.toBe(named);
  await expect(status).toHaveText("Live");
  expect(moved(item, await boxesOf(page, ITEM_PARTS)), "every part while the line counts").toEqual([]);

  // An answer: the list's top row takes its place at the tap (J223; until then the question under it in the list), and every part stands, while hera holds the answer and once it is recorded.
  await page.getByTestId("option").and(page.locator('[data-key="2"]')).click();
  await expect(page.getByTestId("item")).toHaveAttribute("data-item", String(follows));
  await expect(page.getByTestId("strip-line")).toHaveText("Answered Permissive \u00B7 dev-menu");
  await pushedPage(page, "the item an answer went on to");
  expect(moved(item, await boxesOf(page, ITEM_PARTS)), "every part at the answer, the strip in the band").toEqual([]);
  await expect(page.getByTestId("strip-line")).toHaveText("\u2713 Recorded", { timeout: RECORDED_WAIT_MS });
  expect(moved(item, await boxesOf(page, ITEM_PARTS)), "every part once the answer is recorded").toEqual([]);
  expect(paneText("dev-menu")).toContain("Using Permissive for the evaluation.");

  // A screen pushed over the item, the session's pane: the screen every route draws, with the navigation under it and the whole line under its bar.
  await page.getByTestId("item-pane").click();
  await expect(page.getByTestId("pane")).toBeVisible();
  await rootPage(page, "the pane over the item");
  await expect(page.locator(".freshness-room > .freshness"), "the line in its room").toHaveCount(1);
  await page.getByTestId("pane-back").click();
  await expect(page.getByTestId("pane")).toHaveCount(0);
  await pushedPage(page, "the item, back from the pane");
  expect(moved(item, await boxesOf(page, ITEM_PARTS)), "every part, back from the pane").toEqual([]);

  // The dot and word open Health, where the navigation is; and the browser's Back returns to the item.
  await status.click();
  await expect(page.getByTestId("health")).toBeVisible();
  await expect(page.getByTestId("app")).toHaveAttribute("data-route", "health");
  await rootPage(page, "Health");
  await page.goBack();
  await expect(page.getByTestId("item")).toHaveAttribute("data-item", String(follows));
  await pushedPage(page, "the item, back from Health");

  // Back: the list, and every part of its frame where it was before the item was opened.
  await backToTheStream(page);
  await rootPage(page, "the list again");
  expect(moved(list, await boxesOf(page, LIST_PARTS)), "every part of the list's frame, back on the list").toEqual([]);
  await takeSelectReports(guard, browserName, 1);
});

test("onAPhoneAChatsPageHasNoTabBarAndItsBackReturnsToTheNavigation", async ({ page }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: one column");
  await openStream(page);
  await rootPage(page, "the list");
  const list = await boxesOf(page, LIST_PARTS);
  // dev-steward's question is no row of the Inbox (J125 and J131: no conductor's and no steward's item is listed): its page is opened by the
  // link to its tag, as a notification's link opens it.
  await openByLink(page, STEWARD_QUESTION);
  await page.getByTestId("item-menu").click();
  await page.getByTestId("menu-chat").click();
  const chat = page.getByTestId("chat");
  await expect(chat).toHaveAttribute("data-item", /^chat:[0-9a-f]{8}-\d+$/, { timeout: WRITE_WAIT_MS });
  await pushedPage(page, "the chat");
  const status = page.locator(".chat > .bar > .bar-actions > :first-child");
  await expect(status, "the line's dot and word are the first of the bar's actions").toHaveAttribute("data-testid", "freshness");
  await expect(status).toHaveText("Live");
  await expect(status).toHaveAttribute("aria-label", LIVE_LINE);
  const parts = { "the bar": ".chat > .bar", "Back": '[data-testid="chat-back"]', "the title": '[data-testid="chat-title"]', "the line's dot and word": '.chat > .bar [data-testid="freshness"]',
    "More": '[data-testid="chat-more"]', "the foot band": ".foot-band" };
  const stood = await boxesOf(page, parts);
  expect(Object.keys(stood), "the parts of the chat's page").toEqual(Object.keys(parts));
  expect([stood["the line's dot and word"]!.width, stood["the line's dot and word"]!.height >= CONTROL_PX]).toEqual([CONTROL_PX, true]);
  expect(stood["the foot band"]!.y + stood["the foot band"]!.height, "the band at the page's foot").toBeCloseTo(page.viewportSize()?.height ?? 0, 0);
  expect(stood["the foot band"]!.height, "of the height it has on the list").toBe(list["the foot band"]!.height);
  // The line counts on, and nothing of the bar or the band moves.
  const named = await status.getAttribute("aria-label");
  await expect.poll(() => status.getAttribute("aria-label"), { message: "the line counts on", timeout: COUNTS_MS }).not.toBe(named);
  expect(moved(stood, await boxesOf(page, parts)), "every part while the line counts").toEqual([]);
  // The way back: the chat's own Back, and then the item's where the chat stood over an item's entry, to the list and its navigation.
  await page.getByTestId("chat-back").click();
  await expect(chat).toHaveCount(0);
  await expect(page.getByTestId("item").or(page.getByTestId("stream")).first()).toBeVisible();
  if (await page.getByTestId("item").count() > 0) {
    await pushedPage(page, "the item under the chat");
    await backToTheStream(page);
  }
  await rootPage(page, "the list again");
  expect(moved(list, await boxesOf(page, LIST_PARTS)), "every part of the list's frame, back on the list").toEqual([]);
});

// The home indicator's inset, which the foot band takes on an item's page in one column, where no navigation is under it to take it (base.css,
// `.app[data-pushed="true"]`), is no room of the item's: the screen's own measure of whether the item fits its pane (src/ui/item/itemFit.ts) counts it with
// the band. No engine of the suite has such an inset, so the test stands one in, by the root's own property that the band's padding reads, far larger than
// any device's so that the item cannot fit over it: the item, whose panel was pinned, is laid out as one page at the window's next change of size, and with
// the property gone its panel is pinned again. Nothing is written.
test("theBandsBottomInsetIsNoRoomOfTheItems", async ({ page }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: one column");
  openForm("dev-menu");
  await openStream(page);
  await openItem(page, "dev-menu");
  await pushedPage(page, "the item");
  const item = page.getByTestId("item"), app = page.getByTestId("app"), band = page.getByTestId("foot-band");
  const size = page.viewportSize();
  if (size === null) throw new Error("the window has no size");
  // The screen measures itself when its box changes: the window is made shorter and then what it was, each once the screen's own box has followed it and the
  // frames in which its observer is told have passed, since an engine tells an observer nothing of a box that is back at its size within one frame.
  const high = (): Promise<number> => item.evaluate((root) => root.clientHeight);
  const measuredAnew = async (): Promise<void> => {
    const was = await high();
    await page.setViewportSize({ width: size.width, height: size.height - NUDGE_PX });
    await expect.poll(high, "the item's box follows the window").toBe(was - NUDGE_PX);
    await page.waitForTimeout(FRAMES_MS);
    await page.setViewportSize(size);
    await expect.poll(high, "and follows it back").toBe(was);
    await page.waitForTimeout(FRAMES_MS);
  };
  await expect(item).not.toHaveAttribute("data-flow", "true");
  expect(await band.evaluate((part) => getComputedStyle(part).paddingBottom), "the suite's engines have no inset").toBe("0px");
  try {
    await app.evaluate((root, inset) => { (root as HTMLElement).style.setProperty("--inset-band", inset); }, STOOD_IN_INSET);
    expect(await band.evaluate((part) => getComputedStyle(part).paddingBottom), "the band takes the inset the root hands it").toBe(STOOD_IN_INSET);
    await measuredAnew();
    await expect(item, "the item does not fit over the inset, and is one page").toHaveAttribute("data-flow", "true");
  } finally {
    await app.evaluate((root) => { (root as HTMLElement).style.removeProperty("--inset-band"); });
  }
  await measuredAnew();
  await expect(item, "with no inset its panel is pinned again").not.toHaveAttribute("data-flow", "true");
});

test("besideAListAnItemsPageKeepsTheNavigationAndTheWholeLine", async ({ page }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: the list beside the item");
  openForm("dev-menu");
  await openStream(page);
  await openItem(page, "dev-menu");
  await rootPage(page, "the item beside the list");
  await expect(page.locator(".col--list > .freshness"), "the line is the list's").toHaveCount(1);
  await expect(page.locator(".freshness--bar"), "and no bar holds its dot and word").toHaveCount(0);
  await expect(page.locator(".item > .bar > .bar-actions > :first-child")).not.toHaveAttribute("data-testid", "freshness");
  expect(await page.locator(".item > .bar > .bar-actions").evaluate((actions) => getComputedStyle(actions).columnGap), "the actions keep their own gap").toBe("4px");
});

test("theItemsPlaceIsDrawnWholeBesideTheLinesWordLiveAndOffline", async ({ page, guard }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: one column, 390 wide");
  openForm("dev-menu");
  await openStream(page);
  await openItem(page, "dev-menu");
  await pushedPage(page, "the item");
  const place = page.getByTestId("item-position"), status = page.locator('.item > .bar [data-testid="freshness"]');
  await expect(place).toHaveText(/^\d+ of \d+$/);
  await expect(status).toHaveText("Live");
  expect(await placeWhole(page), "the place is drawn whole beside `Live`: " + String(await place.textContent())).toBe(true);
  expect(await roomFor(page, TWO_DIGITS), "the place's box holds a place of two digits each side, beside `Live`").toBe(true);
  const live = await boxesOf(page, ITEM_PARTS);
  // Offline: the word changes, in the same box, and the place has the room it had.
  await goOffline(page);
  try {
    await expect(status).toHaveText("Offline");
    await expect(status).toHaveAttribute("aria-label", /^Offline/);
    await expect(status.locator(".freshness-dot")).toHaveCount(1);
    expect(await placeWhole(page), "the place is drawn whole beside `Offline`: " + String(await place.textContent())).toBe(true);
    expect(await roomFor(page, TWO_DIGITS), "the place's box holds a place of two digits each side, beside `Offline`").toBe(true);
    expect(moved(live, await boxesOf(page, ITEM_PARTS)), "every part of the bar and the band when the line's word changes").toEqual([]);
  } finally {
    await goOnline(page);
  }
  await expect(status).toHaveText("Live");
  expect(moved(live, await boxesOf(page, ITEM_PARTS)), "every part of the bar and the band, live again").toEqual([]);
  takeCutLines(guard);
});
