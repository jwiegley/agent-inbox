// What the page's start and its root make of the tab's icon, in a browser
// (J228; src/ui/tabIcon.ts, src/main.tsx, src/ui/App.tsx; the audit of
// 2026-12-16, findings 4 and 7), against the fixture fleet. Three things that
// unit cases held by the text of those files, or not at all:
//
// - the icon follows the title's count as it comes, goes and comes again:
//   with nothing listed the link names the page's own icon; with one row a
//   drawing; with none again the page's own icon; and with one row again,
//   another question's, the very drawing it named at one before, to the
//   byte. Which number the root hands the icon is a unit case's to hold
//   (`carried`, test/core/app/nav.test.ts), and so are the digits drawn
//   for each number (test/ui/tabIcon.test.ts): a session has one declared
//   question open at a time, and a second row of the fleet's own beside it
//   came and went by the fleet's timing (tried with dev-prose's chat), so no
//   case here lists two rows;
// - a failure of the icon is told. Until that audit every failure was
//   swallowed: a browser that drew no count on a tab said so nowhere. Here
//   the page's own icon is served as bytes that are no picture. With a row
//   listed the title carries its count, the link still names the page's own
//   icon, and the page has written one error to its console, the fault's
//   name and no more: `page fault (internal): IconFault(picture: ...)`. The
//   guard of fixtures.ts fails every case on a console error it was not
//   told to expect, so from here on an engine of the suite that cannot draw
//   the icon fails the cases that list a row; this case takes its one line.
//   Served the picture again, the page asks for it at the next count it has
//   to draw, and draws;
// - and a page that leaves while its picture is still loading writes no
//   fault: the navigation cut the loading, and the page tells a fault only
//   a moment later and while it still stands.
//
// Each case has an Inbox of its own (support/glancePage.ts, `ownList`), on a
// device of its own under no hold, whose only rows are the polls it declares
// for dev-prose, one at a time. What the file types and leaves, in a
// project: five operations, `> Keep` five times in dev-prose's pane, each
// the answer to a poll that a case declared; three devices paired; no
// declared question standing.
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { FAULT_TOLD_AFTER_MS } from "../src/ui/tabIcon";
import { expect, paced, pairIn, takeLines, test } from "./fixtures";
import { answered, declaredPoll, PROSE, toTheStream } from "./support/appPage";
import { readEnv } from "./support/env";
import { typedIn } from "./support/fleet";
import { uniqueName } from "./support/gateway";
import { ownList } from "./support/glancePage";
import { LIST_SETTLE_MS, openStream, ROW_WAIT_MS, rowOf, waitedOut } from "./support/page";

// The tab's icon, by its link, and what the page's link names as it is served (index.html).
const TAB_ICON = 'head link[rel="icon"]', OWN_ICON = "/icons/icon-192.png";
// The link's address while it names the page's own drawing: a PNG of a canvas.
const DRAWING = /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/;
// The one line the page writes for a picture that did not load: whose fault, its kind, and the fault's name, which is the step and the
// name of the error the engine's decoder gave.
const PICTURE_FAULT = /^page fault \(internal\): IconFault\(picture: [A-Za-z]+\)$/;
// A case: the pairing, two polls read and two answers recorded.
const CASE_MS = 300_000;
// How long the page is given to write a line it should not write: twice what it waits before it writes a fault (FAULT_TOLD_AFTER_MS).
const QUIET_MS = 2 * FAULT_TOLD_AFTER_MS;

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

const mineOf = (what: string): string => "Keep the tab icon's " + what + " of " + test.info().project.name + " at " + String(Date.now());

// A device of the test's own, paired in `fresh`, at the stream under no hold, whose Inbox lists only the polls whose question begins with `mine`.
async function ownInbox(fresh: BrowserContext, mine: string): Promise<Page> {
  await ownList(fresh, mine);
  const { page } = await pairIn(fresh, uniqueName("icon"));
  await openStream(page, 0);
  return page;
}

// The link's address once the title reads `title` and the link names a drawing.
async function drawnAt(page: Page, icon: Locator, title: string): Promise<string> {
  await expect(page).toHaveTitle(title);
  await expect(icon, "under the title " + title + " the icon is the page's drawing").toHaveAttribute("href", DRAWING);
  return (await icon.getAttribute("href")) ?? "";
}

// The poll `id` answered from its own screen, its answer recorded, and the page at the stream's root again, whatever the pass went on to.
async function answeredAndBack(page: Page, id: string): Promise<void> {
  const typed = typedIn(PROSE);
  await waitedOut(page, LIST_SETTLE_MS);
  await answered(page, id, typed);
  await toTheStream(page);
}

test("theTabsIconFollowsTheTitlesCountAsItComesGoesAndComesAgain", async ({ fresh }) => {
  test.setTimeout(CASE_MS);
  const mine = mineOf("count");
  const page = await ownInbox(fresh, mine);
  const icon = page.locator(TAB_ICON);
  await expect(page.getByTestId("stream-clear")).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(page).toHaveTitle("Inbox");
  await expect(icon, "an Inbox that lists nothing: the page's own icon").toHaveAttribute("href", OWN_ICON);

  // One row: the title carries its count, and the link names a drawing.
  const first = declaredPoll(mine + ", the first row?");
  await expect(rowOf(page, first)).toBeVisible({ timeout: ROW_WAIT_MS });
  const one = await drawnAt(page, icon, "(1) Inbox");

  // None, his answer having taken the row: the title is the word alone, and the link names what it named as the page was served.
  await answeredAndBack(page, first);
  await expect(page).toHaveTitle("Inbox");
  await expect(icon, "the Inbox emptied: the page's own icon again").toHaveAttribute("href", OWN_ICON);

  // One row again, another question: the title's count is what it was, and the link names the very drawing it named then.
  const second = declaredPoll(mine + ", the second row?");
  await expect(rowOf(page, second)).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(page).toHaveTitle("(1) Inbox");
  await expect(icon, "one row again: the drawing of one row, to the byte").toHaveAttribute("href", one);

  // It is answered, so that no declared question is left standing.
  await answeredAndBack(page, second);
  await expect(page).toHaveTitle("Inbox");
  await expect(icon).toHaveAttribute("href", OWN_ICON);
});

test("aTabIconWhosePictureDoesNotLoadIsToldOnceOnTheConsoleAndThePagesOwnIconStands", async ({ fresh, guard, browserName }) => {
  test.setTimeout(CASE_MS);
  // The page's own icon, served as bytes that are no picture: the engine's decoder refuses them, and no request fails. How often it
  // is asked for is the page's doing in Chromium and WebKit, whose headless builds load no icon for a tab; Firefox loads the link's
  // address for its own tab too, at a time of its choosing, so there the count is held to nothing.
  const counted = browserName !== "firefox";
  let broken = true, asked = 0;
  await fresh.route("**" + OWN_ICON, async (route) => {
    asked += 1;
    if (broken) await route.fulfill({ status: 200, contentType: "image/png", body: "no picture" });
    else await route.continue();
  });
  const mine = mineOf("fault");
  const page = await ownInbox(fresh, mine);
  const icon = page.locator(TAB_ICON);
  await expect(page.getByTestId("stream-clear")).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(page).toHaveTitle("Inbox");
  await expect(icon, "an Inbox that lists nothing: the page's own icon").toHaveAttribute("href", OWN_ICON);
  expect(guard.console, "nothing is written while no count is drawn").toEqual([]);
  if (counted) expect(asked, "no picture is asked for while no count is drawn").toBe(0);

  // A row is listed: the title carries its count, the picture is asked for and does not load, and the link keeps the page's own icon.
  const first = declaredPoll(mine + ", the first row?");
  await expect(rowOf(page, first)).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(page).toHaveTitle("(1) Inbox");
  await expect.poll(() => guard.console.filter((line) => PICTURE_FAULT.test(line)).length, "the page writes the icon's fault to its console").toBe(1);
  await page.waitForTimeout(QUIET_MS);
  await expect(icon, "the picture did not load: the page's own icon stands").toHaveAttribute("href", OWN_ICON);
  // One line, the fault's name alone; the test takes it, and whatever else the page wrote fails the case at its end.
  const [line] = guard.console.filter((written) => PICTURE_FAULT.test(written));
  if (line === undefined) throw new Error("no line of the icon's fault");
  expect(takeLines(guard, line), "the lines of the icon's fault").toBe(1);
  if (counted) expect(asked, "the picture was asked for once").toBe(1);
  // The page shows no fault for it: the line of the stream reads live.
  await expect(page.getByTestId("freshness")).toHaveAttribute("data-state", "live");

  // His answer empties the list: no count, nothing to draw, and nothing asked or written.
  await answeredAndBack(page, first);
  await expect(page).toHaveTitle("Inbox");
  await expect(icon).toHaveAttribute("href", OWN_ICON);
  if (counted) expect(asked, "no picture is asked for where no count is drawn").toBe(1);

  // The picture is served again. At the next count the page has to draw it asks for the picture once more, and draws.
  broken = false;
  const second = declaredPoll(mine + ", the second row?");
  await expect(rowOf(page, second)).toBeVisible({ timeout: ROW_WAIT_MS });
  await drawnAt(page, icon, "(1) Inbox");
  if (counted) expect(asked, "the picture was asked for again, once").toBe(2);
  expect(guard.console.filter((written) => PICTURE_FAULT.test(written)), "no second fault is written").toEqual([]);

  // It is answered, so that no declared question is left standing.
  await answeredAndBack(page, second);
  await expect(page).toHaveTitle("Inbox");
  await expect(icon).toHaveAttribute("href", OWN_ICON);
});

// A page that is on its way out while the icon's picture is still loading writes nothing: the navigation cuts the loading, which
// is no failure of the icon (`toldByAPageThatStands` of src/ui/tabIcon.ts). The picture's answer is held back while the page is
// loaded anew, twice. WebKit cuts the loading as the navigation begins, before the page hears `pagehide`: with the fault written
// at once, this case fails there with two lines of it (seen 2026-12-17, in both WebKit projects; Chromium and Firefox wrote none).
test("aPageThatLeavesWhileTheIconsPictureLoadsWritesNoFault", async ({ fresh, guard }) => {
  test.setTimeout(CASE_MS);
  let held = true;
  const waiting: (() => void)[] = [];
  await fresh.route("**" + OWN_ICON, async (route) => {
    if (held) await new Promise<void>((resolve) => { waiting.push(resolve); });
    await route.continue().catch(() => undefined);
  });
  const mine = mineOf("leaving");
  const page = await ownInbox(fresh, mine);
  const icon = page.locator(TAB_ICON);
  await expect(page.getByTestId("stream-clear")).toBeVisible({ timeout: ROW_WAIT_MS });
  const poll = declaredPoll(mine + ", the row?");
  await expect(rowOf(page, poll)).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(page).toHaveTitle("(1) Inbox");
  // The picture is asked for and not answered: the link keeps the page's own icon, and the page is loaded anew meanwhile, by a
  // reload and by its address, each time with the picture of the page before it still on its way.
  let loads = 0;
  for (const load of [() => page.reload(), () => page.goto("/stream")]) {
    await expect(page).toHaveTitle("(1) Inbox");
    // The page that stands has asked for its picture, which is held: one asking more than the pages before it made.
    const want = loads + 1;
    await expect.poll(() => waiting.length, "the pictures asked for, and held").toBeGreaterThanOrEqual(want);
    await expect(icon).toHaveAttribute("href", OWN_ICON);
    await paced(page);
    await load();
    loads += 1;
  }
  await expect(page).toHaveTitle("(1) Inbox");
  // Longer than a page waits before it writes a fault: no page that left wrote one, and the page that stands has none to write.
  await page.waitForTimeout(QUIET_MS);
  expect(guard.console.filter((written) => written.includes("IconFault")), "no fault of the icon is written by a page that left").toEqual([]);
  // The picture is let through: the page that stands draws its count.
  held = false;
  for (const answer of waiting.splice(0)) answer();
  await drawnAt(page, icon, "(1) Inbox");
  await answeredAndBack(page, poll);
  await expect(icon).toHaveAttribute("href", OWN_ICON);
});
