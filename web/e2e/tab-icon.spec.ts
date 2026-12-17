// What the page's start and its root make of the tab's icon, in a browser
// (J228; src/ui/tabIcon.ts, src/main.tsx, src/ui/App.tsx; the audit of
// 2026-12-16, findings 4 and 7), against the fixture fleet. Two things that
// unit cases held by the text of those files, or not at all:
//
// - the icon carries the one number the title carries, as it changes: with
//   one row listed the link names a drawing; with two, another drawing; and
//   back at one, the very drawing it named at one before, to the byte. The
//   digits themselves are the unit cases' to hold (test/ui/tabIcon.test.ts),
//   and so is which number that is (`carried`, test/core/app/nav.test.ts):
//   here the link follows the title through each change of it, and a count
//   that is the same is drawn the same. That an Inbox which lists nothing
//   has the page's own icon is last-row.spec.ts's last case, and the second
//   case's here;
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
//   to draw, and draws.
//
// Each case has an Inbox of its own (support/glancePage.ts, `ownList`), on a
// device of its own under no hold. The first lists dev-prose's chat, brought
// into the stream by a question of the session's that a pass pages, and the
// one poll the case declares for dev-prose: a session has one declared
// question open at a time, so the second row is its chat's. The second
// lists the case's polls alone, one after the other. What the file types
// and leaves, in a project: three operations, `> Keep` three times in
// dev-prose's pane, each the answer to a poll that a case declared;
// dev-prose says one thing more, the fleet's own act (`later`); two devices
// paired; no declared question standing, and dev-prose's chat in the stream
// under a question of the session's, as chat-scroll.spec.ts leaves it.
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { expect, pairIn, takeLines, test } from "./fixtures";
import { answered, declaredPoll, PROSE, toTheStream } from "./support/appPage";
import { readEnv } from "./support/env";
import { chatRow } from "./support/chat";
import { later, scan, typedIn } from "./support/fleet";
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
// How long the page is given to write a line it should not write.
const QUIET_MS = 2_000;

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

const mineOf = (what: string): string => "Keep the tab icon's " + what + " of " + test.info().project.name + " at " + String(Date.now());

// A device of the test's own, paired in `fresh`, at the stream under no hold, whose Inbox lists only the polls whose question begins with
// `mine`, and dev-prose's chat where `chat`.
async function ownInbox(fresh: BrowserContext, mine: string, chat: boolean = false): Promise<Page> {
  await ownList(fresh, mine, chat ? [PROSE] : []);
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

test("theTabsIconFollowsTheTitlesCountThroughEachChangeOfIt", async ({ fresh }, info) => {
  test.setTimeout(CASE_MS);
  // dev-prose's chat is brought into the stream, by a question of the session's that a pass pages: the list's one row.
  later(PROSE, "Which number does the tab's icon carry, " + info.project.name + "?", { unposted: true });
  scan();
  const mine = mineOf("count");
  const page = await ownInbox(fresh, mine, true);
  const icon = page.locator(TAB_ICON);
  await expect(chatRow(page, PROSE)).toBeVisible({ timeout: ROW_WAIT_MS });
  const one = await drawnAt(page, icon, "(1) Inbox");

  // A second row, the case's own poll: another count in the title, and another drawing.
  const poll = declaredPoll(mine + ", the second row?");
  await expect(rowOf(page, poll)).toBeVisible({ timeout: ROW_WAIT_MS });
  const two = await drawnAt(page, icon, "(2) Inbox");
  expect(two, "two rows are drawn otherwise than one").not.toBe(one);

  // One row again, his answer having taken the poll: the title's count is what it was, and the link names the very drawing it named then.
  await answeredAndBack(page, poll);
  await expect(rowOf(page, poll)).toHaveCount(0);
  await expect(page).toHaveTitle("(1) Inbox");
  await expect(icon, "one row again: the drawing of one row, to the byte").toHaveAttribute("href", one);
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
