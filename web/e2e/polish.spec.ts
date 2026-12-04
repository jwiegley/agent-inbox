// What the polish wave's behaviour fixes do in a browser (2026-12-02; the
// audits against Google's Modern Web Guidance, by their rows). Each test
// names its row. The two of the wave that need a long list stand in
// stream.spec.ts, and the Fleet's return in fleet.spec.ts.
//
// - Audit 2, row 8: a sheet closes by a press on its scrim, which presses
//   nothing of the page behind it, and by no text selection dragged out of
//   its field and let go over the scrim.
// - Audit 2, row 7: a control that cannot be pressed names a line that says
//   why, drawn beside it, and that line's coming and going move nothing.
// - Audit 1, rows 10 and 12, as John ruled it (J114): the rows under a row
//   he dealt with slide up into its place; the row itself goes at once.
// - Audit 2, row 13, as John ruled it (J115): Return in the one-line field of
//   the Reply's sheet and of the letter sheet sends, as Send does.
// - Audit 1, row 15: an item opened in the one pane takes the focus on its
//   question, and an Undo that goes while it has the focus hands it to the
//   question on screen.
// - Audit 1, row 13: the page's notice waits while a sheet stands open, and
//   is shown when the sheet has gone.
// - Audit 2, row 6: in Firefox the value of the hold's bar is the look's
//   accent, as it is in the other engines, and not Firefox's own blue.
// - Audit 2, row 9: a menu moves by Up, Down, Home and End, which reach
//   neither the list nor the page's own keys; Tab leaves and shuts it; and
//   Escape gives the focus back to the control that opened it, the row's
//   More for a menu a right click opened.
//
// The run has one fleet, which the projects use one after another: each test
// that needs a question asks for it first (`openForm`), and ends with
// nothing written, or with its own write settled.
import type { Locator, Page } from "@playwright/test";
import { SLACK_PX } from "../src/ui/look/extent";
import { SLIDE_MS } from "../src/ui/look/slide";
import { fixture } from "../test/support/node";
import { expect, pairIn, test } from "./fixtures";
import { digestOf, objectOf } from "./support/digest";
import { readEnv } from "./support/env";
import { answerMenuInThePane, openForm } from "./support/fleet";
import { openGallery } from "./support/gallery";
import { uniqueName } from "./support/gateway";
import {
  answersOf, FRAMES_MS, HAND_MS, HOLD_S, itemWrites, join, leaveTheList, letPass, LIST_SETTLE_MS, listedIds, longStream, member, noticeSaid, onlyQuestions, open, openByLink, openItem, openListAnew, openStream, question, RECORDED_WAIT_MS, ROW_START, ROW_WAIT_MS, rowOf,
  standInClipboard, stopClock, takeSelectReports, waitedOut, watch, WRITE_WAIT_MS,
} from "./support/page";

// What a test types into a Reply that it never sends.
const TYPED = "Kept in the sheet";
// How many notices a test joins to its page's syncs (support/page.ts, longStream).
const NOTICES = 3;
// How far a box may stand from where it stood and count as still: a box's edges fall between pixels.
const STILL_PX = 0.5;
// What a test sends by Return: a Reply's one line, and a letter's condition.
const SENT_BY_RETURN = "Sent by Return", CONDITION = "only on staging";
// How long a test looks for a request that must not have gone.
const NOTHING_SENT_MS = 1_500;
// How long hera has to say a question just asked a second time: its row's words change within seconds of the asking, and a row is measured only once they stand.
const SECOND_WORD_MS = 12_000;
// How long the frames of a list are read for after a row left it: past the slide and the list's settle time.
const SLID_MS = 700;
// How many notices make a list longer than its scroller, so that it can be scrolled and stays where it was scrolled to when a row leaves it; and how far
// the list is scrolled past a section's head, at the least, for the head to be kept at the scroller's top.
const MANY_NOTICES = 30, PAST_THE_HEAD_PX = 24;
// How many polls a test joins above the fleet's questions (longStream), so that a question of the fleet's is not the list's first row.
const POLLS_ABOVE = 2;
// How much of a stopped clock is let pass for the session's passing line to go: it stands for 2 s, and the session takes it away at its next tick, a second apart.
const GONE_MS = 4_000;

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

// Audit 2, row 8 (`useModal` of src/ui/look/useModal.ts, `ScrimPress` of src/ui/look/scrimPress.ts). The dialog
// says no `closedby`: with it, in Playwright's WebKit, this test's press on the scrim with a finger pressed the
// way back that stood behind it. The Reply's sheet over dev-menu's question, with a text typed. With a mouse, the text is
// selected by a drag that begins in the field and is let go over the scrim: the sheet stands, its text with it.
// Then a press on the scrim, at the place of a control of the page behind, the list's way back on a phone and the
// navigation's first entry beside a list: the sheet closes, that control is not pressed, the item's screen stands
// as it stood, and the text is there when Reply is opened again. Escape closes it too, with a keyboard. Nothing
// is written to any item.
test("aSheetClosesByAPressOnItsScrimAndByNoSelectionDraggedOutOfItsField", async ({ page, profile }, info) => {
  const phone = info.project.name.endsWith("-phone");
  openForm("dev-menu");
  const seen = watch(profile.context);
  await openStream(page);
  await expect(question(page, "dev-menu")).toBeVisible({ timeout: ROW_WAIT_MS });
  const item = page.getByTestId("item"), sheet = page.getByTestId("sheet"), reply = page.getByTestId("escape-reply"), field = page.getByTestId("sheet-text");
  const id = await openItem(page, "dev-menu");
  const path = new URL(page.url()).pathname;
  const openReply = async (): Promise<void> => {
    await expect(reply).toBeEnabled({ timeout: WRITE_WAIT_MS });
    await reply.click();
    await expect(sheet).toHaveAttribute("data-sheet", "reply");
  };
  // The page behind the sheet stands as it stood: the item's screen, at its path.
  const stoodStill = async (what: string): Promise<void> => {
    await page.waitForTimeout(HAND_MS);
    await expect(item, what + ": the item's screen stands").toHaveAttribute("data-item", id);
    expect(new URL(page.url()).pathname, what + ": the page is where it was").toBe(path);
  };

  await openReply();
  await field.fill(TYPED);
  // A place on the scrim, over a control of the page behind: outside the sheet's own box.
  const behind = await page.getByTestId(phone ? "item-back" : "nav-stream").boundingBox(), own = await sheet.boundingBox(), typed = await field.boundingBox();
  if (behind === null || own === null || typed === null) throw new Error("the sheet, its field or the control behind it is not drawn");
  const at = { x: behind.x + behind.width / 2, y: behind.y + behind.height / 2 };
  expect(at.x < own.x || at.x > own.x + own.width || at.y < own.y || at.y > own.y + own.height, "the place of the press is outside the sheet's box").toBe(true);

  if (!phone) {
    // A selection dragged out of the field, and let go over the scrim: the sheet stands, with its text.
    await page.mouse.move(typed.x + typed.width / 2, typed.y + typed.height / 2);
    await page.mouse.down();
    await page.mouse.move((typed.x + at.x) / 2, (typed.y + at.y) / 2, { steps: 4 });
    await page.mouse.move(at.x, at.y, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(HAND_MS);
    await expect(sheet, "a selection let go over the scrim closes no sheet").toHaveAttribute("data-sheet", "reply");
    await expect(field).toHaveValue(TYPED);
    await page.mouse.move(2, 2);
  }

  // A press on the scrim: the sheet closes, and what stands behind the press is not pressed.
  if (phone) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
  await expect(sheet, "a press on the scrim closes the sheet").toHaveCount(0);
  await stoodStill("after the scrim's press");

  // The text was kept; and with a keyboard Escape closes the sheet too.
  await openReply();
  await expect(field).toHaveValue(TYPED);
  if (phone) await page.getByTestId("sheet-cancel").tap();
  else await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await stoodStill("after the sheet closed again");
  expect(itemWrites(seen), "nothing was written to any item").toEqual([]);
});

// Where `of` begins, down the window.
async function topOf(of: Locator): Promise<number> {
  const box = await of.boundingBox();
  if (box === null) throw new Error("what is measured is not drawn");
  return box.y;
}

// Audit 2, row 7 (src/ui/look/Reason.tsx; the lines of src/core/lines.ts under "Why a control cannot be pressed"),
// for a control that John's own press makes ready, on a device of the test's own with three notices joined to its
// syncs, which hera does not hold. Mark read, while Select is on and nothing is picked, names the line under the
// tools, `Pick the notices to mark read.`; a notice picked empties that line, whose room is kept, and no row of
// the list moves. Nothing is written to any item. (A part of the filter with nothing to choose is not drawn since
// 2026-12-04, and says no reason: test/ui/reason.test.ts, and e2e/tools.spec.ts for the form in a browser.)
test("markReadSaysWhyItCannotBePressedAndAPickMovesNothing", async ({ fresh }) => {
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("unpicked"));
  const end = await longStream(page, NOTICES);
  try {
    await openStream(page);
    const rows = page.getByTestId("row"), notice = rowOf(page, "page:" + "1".padStart(32, "0"));
    await expect(notice).toHaveCount(1, { timeout: ROW_WAIT_MS });
    const markRead = page.getByTestId("select-read"), unpicked = page.getByTestId("select-read-reason");
    await page.getByTestId("stream-select").click();
    await expect(markRead).toBeDisabled();
    await expect(unpicked).toHaveText("Pick the notices to mark read.");
    expect(await markRead.getAttribute("aria-describedby"), "Mark read names its reason").toBe(await unpicked.getAttribute("id"));
    // The notice is brought into view before anything is measured, so that the pick scrolls nothing.
    await notice.scrollIntoViewIfNeeded();
    const before = [await topOf(rows.first()), await topOf(notice), await topOf(markRead)];
    await notice.getByTestId("select-box").check();
    await expect(markRead).toBeEnabled();
    await expect(markRead).not.toHaveAttribute("aria-describedby");
    await expect(unpicked, "the reason's room is kept, empty").toHaveText("\u00A0", { useInnerText: false });
    await expect(unpicked).toHaveAttribute("aria-hidden", "true");
    const after = [await topOf(rows.first()), await topOf(notice), await topOf(markRead)];
    for (const [at, was] of before.entries()) expect(Math.abs((after[at] ?? 0) - was), "a pick moved what stood at " + String(was) + " to " + String(after[at])).toBeLessThanOrEqual(STILL_PX);
    await page.getByTestId("stream-select").click();
    await expect(markRead).toHaveCount(0);
    await expect(unpicked).toHaveCount(0);
    expect(itemWrites(seen), "nothing was written to any item").toEqual([]);
  } finally {
    await end();
  }
});

// The question the fixture fleet's steward asks.
const STEWARD_QUESTION = "stq:dev-steward:dev-1";

// The same, for the letter sheet of a steward's question, a wire sample joined to the page's syncs: its Send,
// before a letter is chosen, names the line under the letters, `Choose a letter first.`; a letter chosen empties
// it, and neither the options under it, nor the field, nor Send moves. Nothing is written to any item. A steward's
// question is no row of the Inbox since J125 (John's word of 2026-12-03: "Just omit all conductor and steward
// messages altogether"), so the case opens it by the link to its tag, where it opened its row.
test("theLetterSheetsSendSaysWhyItCannotBePressedAndALetterMovesNothing", async ({ fresh }) => {
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("unchosen"));
  const read: unknown = JSON.parse(fixture("steward-ready"));
  const steward = objectOf(read), stewardId = String(steward["id"]);
  const end = await join(page, [{ ...steward, display_digest: await digestOf({ item: steward }) }]);
  try {
    await openStream(page);
    await expect(page.getByTestId("stream-title")).toHaveText(/^Inbox/, { timeout: ROW_WAIT_MS });
    await expect(rowOf(page, stewardId), "the steward's question is no row").toHaveCount(0);
    await page.goto("/item/" + String(steward["tag"]));
    await expect(page.getByTestId("item")).toHaveAttribute("data-item", stewardId, { timeout: ROW_WAIT_MS });
    await expect(page.getByTestId("item")).toHaveAttribute("data-bar", "options");
    const reply = page.getByTestId("escape-reply"), sheet = page.getByTestId("sheet"), send = page.getByTestId("sheet-send"), unchosen = page.getByTestId("sheet-letter-reason");
    await expect(reply).toBeEnabled({ timeout: WRITE_WAIT_MS });
    await reply.click();
    await expect(sheet).toHaveAttribute("data-sheet", "condition");
    await expect(send).toBeDisabled();
    await expect(unchosen).toHaveText("Choose a letter first.");
    expect(await send.getAttribute("aria-describedby"), "Send names its reason").toBe(await unchosen.getAttribute("id"));
    const under = [sheet.locator(".item-option-list"), page.getByTestId("sheet-text"), send];
    const stood = await Promise.all(under.map((one) => topOf(one)));
    await page.getByTestId("sheet-letter").first().click();
    await expect(send).toBeEnabled();
    await expect(send).not.toHaveAttribute("aria-describedby");
    await expect(unchosen).toHaveAttribute("aria-hidden", "true");
    const stands = await Promise.all(under.map((one) => topOf(one)));
    for (const [at, was] of stood.entries()) expect(Math.abs((stands[at] ?? 0) - was), "a letter chosen moved what stood at " + String(was) + " to " + String(stands[at])).toBeLessThanOrEqual(STILL_PX);
    await page.getByTestId("sheet-cancel").click();
    await expect(sheet).toHaveCount(0);
    expect(itemWrites(seen), "nothing was written to any item").toEqual([]);
  } finally {
    await end();
  }
});

// Audit 2, row 9 (`menuKeys` and `menuMove` of src/ui/look/menuKeys.ts), with a keyboard, on a device of the test's
// own with three notices joined to its syncs. A row's menu, opened by its More, is a menu to a reader of the page.
// Down, Up, Home and End move the focus among its items, round the ends, and none of them scrolls the list, selects
// another row or opens anything; J, a key of the page's own, does nothing under the menu, as before. Tab leaves
// the menu, which shuts, the focus on what follows it. Escape shuts it and gives the focus back to More; and so
// for a menu a right click opened, whose opener is the row's More. The item's bar's menu moves the same way.
// Nothing is written to any item.
test("aMenuMovesByItsKeysAndShutsWhenTheFocusLeavesIt", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a keyboard");
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("menu-keys"));
  const end = await longStream(page, NOTICES);
  try {
    await openStream(page);
    const row = rowOf(page, "page:" + "2".padStart(32, "0")), more = row.getByTestId("row-more"), menu = page.getByTestId("row-menu"), items = menu.getByTestId("menu-item");
    await expect(row).toHaveCount(1, { timeout: ROW_WAIT_MS });
    await waitedOut(page, LIST_SETTLE_MS);
    await row.scrollIntoViewIfNeeded();
    // Which of the menu's items has the focus, by its place; -1 while none has. And what the page shows besides: how far the list is scrolled, which row is selected, and which item's screen stands.
    const focused = (): Promise<number> => items.evaluateAll((all) => all.findIndex((one) => one === document.activeElement));
    const around = (): Promise<{ scrolled: number; selected: string[]; item: string | null; path: string }> => page.evaluate(() => ({
      scrolled: document.querySelector('[data-testid="stream"]')?.closest(".scroll")?.scrollTop ?? -1,
      selected: [...document.querySelectorAll('[data-testid="row"][data-selected="true"]')].map((one) => one.getAttribute("data-item") ?? ""),
      item: document.querySelector('[data-testid="item"]')?.getAttribute("data-item") ?? null, path: location.pathname,
    }));

    await row.hover();
    await more.click();
    await expect(menu).toBeVisible();
    await expect(menu).toHaveAttribute("role", "menu");
    await expect(more).toHaveAttribute("aria-haspopup", "menu");
    const count = await items.count();
    expect(count, "the items of a notice's menu").toBeGreaterThanOrEqual(2);
    expect(await items.evaluateAll((all) => all.map((one) => [one.getAttribute("role"), one.getAttribute("tabindex")])), "each item is a menu's, and no Tab's").toEqual(Array.from({ length: count }, () => ["menuitem", "-1"]));
    await expect.poll(focused, "the menu takes the focus as it opens").toBeGreaterThanOrEqual(0);
    const stood = await around();

    // Home, End, and the arrows round both ends.
    await page.keyboard.press("Home");
    expect(await focused()).toBe(0);
    await page.keyboard.press("ArrowUp");
    expect(await focused(), "Up from the first item is the last").toBe(count - 1);
    await page.keyboard.press("ArrowDown");
    expect(await focused(), "Down from the last item is the first").toBe(0);
    await page.keyboard.press("ArrowDown");
    expect(await focused()).toBe(1);
    await page.keyboard.press("End");
    expect(await focused()).toBe(count - 1);
    // A key of the page's own, under the menu.
    await page.keyboard.press("j");
    await page.waitForTimeout(HAND_MS);
    await expect(menu).toBeVisible();
    expect(await focused()).toBe(count - 1);
    expect(await around(), "the menu's keys moved nothing of the page").toEqual(stood);

    // Tab leaves the menu, which shuts; the focus is on a control of the page, and in no menu.
    await page.keyboard.press("Tab");
    await expect(menu).toHaveCount(0);
    expect(await page.evaluate(() => {
      const active = document.activeElement;
      return active !== null && active !== document.body && active.closest(".menu") === null;
    }), "after Tab the focus stands on a control outside the menu").toBe(true);

    // Escape gives the focus back to More.
    await row.hover();
    await more.click();
    await expect(menu).toBeVisible();
    await expect.poll(focused).toBeGreaterThanOrEqual(0);
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(more, "the control that opened the menu has the focus again").toBeFocused();

    // A menu a right click opened: its opener is the row's More.
    await row.getByTestId("row-open").click({ button: "right", position: ROW_START });
    await expect(menu).toBeVisible();
    await expect.poll(focused).toBeGreaterThanOrEqual(0);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(more, "the row's More has the focus after a menu a right click opened").toBeFocused();

    // The item's bar's menu: the same keys, and Escape back to its More.
    await open(page, row, "notice");
    const itemMore = page.getByTestId("item-menu"), entries = page.locator('.item > .bar > .menu [role="menuitem"]:not(:disabled)');
    await itemMore.click();
    await expect(page.locator(".item > .bar > .menu")).toHaveAttribute("role", "menu");
    const onEntry = (): Promise<number> => entries.evaluateAll((all) => all.findIndex((one) => one === document.activeElement));
    await expect.poll(onEntry).toBeGreaterThanOrEqual(0);
    const entryCount = await entries.count();
    await page.keyboard.press("Home");
    expect(await onEntry()).toBe(0);
    await page.keyboard.press("End");
    expect(await onEntry()).toBe(entryCount - 1);
    await page.keyboard.press("ArrowDown");
    expect(await onEntry()).toBe(0);
    await page.keyboard.press("Escape");
    await expect(page.locator(".item > .bar > .menu")).toHaveCount(0);
    await expect(itemMore).toBeFocused();
    expect(itemWrites(seen), "nothing was written to any item").toEqual([]);
  } finally {
    await end();
  }
});

// Audit 2, row 6 (src/styles/base.css, `.strip progress::-moz-progress-bar`), in the gallery's strip with its Undo,
// whose bar stands at 0.4 of its length: Firefox draws the bar's value by a pseudo-element of its own name, and
// in its own blue where the sheet names none (rgb(0, 100, 180), seen before the rule). The value's colour, as
// Firefox computes it, is the look's accent, in both themes, and is not the track's. The other engines' parts are
// read off a picture (gallery.spec.ts, theHoldsBarShowsItsValueOnItsTrackInBothThemes), since they give no
// computed style for theirs.
test("theHoldsBarIsTheAccentInFirefox", async ({ page, browserName }) => {
  test.skip(browserName !== "firefox", "Firefox alone names the bar's value `::-moz-progress-bar`, and computes its style");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  for (const theme of ["light", "dark"] as const) {
    await openGallery(page, { theme });
    const bar = page.locator('[data-state="strip-undoable"] progress');
    await expect(bar).toHaveCount(1);
    const colours = await bar.evaluate((element) => {
      // The accent as the engine computes it: read off an element of the test's own that is given it.
      const probe = document.createElement("span");
      probe.style.backgroundColor = "var(--accent)";
      element.after(probe);
      const accent = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return { value: getComputedStyle(element, "::-moz-progress-bar").backgroundColor, track: getComputedStyle(element).backgroundColor, accent };
    });
    expect(colours.value, theme + ": the value's colour, of " + JSON.stringify(colours)).toBe(colours.accent);
    expect(colours.value, theme + ": the value is told from its track").not.toBe(colours.track);
  }
});

// Audit 1, row 13 (`NoticeBoard.yieldTo` of src/core/notice.ts with `sheet`; `sheetsOpen` of
// src/ui/look/useModal.ts), on a device of the test's own whose clock is the test's, stopped once the item stands,
// so that the passing line's 2 s are the test's to spend. Copy id of the item's menu says `Copied` on the page's
// notice. The item's Reply is opened while it says so: under the sheet the notice shows nothing, for as long as
// the sheet stands; closed half a second later, the notice says `Copied` again, and goes when the line's own time
// is over. The clipboard is the test's stand-in, and nothing is written to any item.
test("aNoticeWaitsWhileASheetStandsAndIsShownWhenItCloses", async ({ fresh }) => {
  await fresh.clock.install();
  openForm("dev-menu");
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("waits"));
  await openStream(page);
  const id = await openItem(page, "dev-menu");
  const reply = page.getByTestId("escape-reply"), sheet = page.getByTestId("sheet"), notice = page.getByTestId("foot-band").getByTestId("stream-line");
  await expect(reply).toBeEnabled({ timeout: WRITE_WAIT_MS });
  const taken = await standInClipboard(page, true), said = await noticeSaid(page);
  await stopClock(page);

  // Copy id: the notice says what became of the copy.
  await page.getByTestId("item-menu").click();
  await letPass(page, FRAMES_MS);
  await page.getByTestId("menu-copy").click();
  await letPass(page, FRAMES_MS);
  await expect.poll(taken, "what Copy id put on the clipboard").toEqual([id]);
  await expect(notice).toHaveText("Copied");

  // The Reply's sheet, opened while the notice says so: the notice shows nothing under it.
  await reply.click();
  await letPass(page, FRAMES_MS);
  await expect(sheet).toHaveAttribute("data-sheet", "reply");
  await expect(notice, "no notice is shown behind a sheet").toHaveText("");
  await letPass(page, HAND_MS / 2);
  await expect(notice).toHaveText("");

  // The sheet closed: the notice that waited is shown, and goes when its own time is over.
  await page.getByTestId("sheet-cancel").click();
  await letPass(page, FRAMES_MS);
  await expect(sheet).toHaveCount(0);
  await expect(notice, "the notice that waited is shown once the sheet has gone").toHaveText("Copied");
  await letPass(page, GONE_MS);
  await expect(notice).toHaveText("");
  expect(await said(), "what the notice said, from before the copy").toEqual([["", "neutral"], ["Copied", "success"], ["", "neutral"], ["Copied", "success"], ["", "neutral"]]);
  expect(itemWrites(seen), "nothing was written to any item").toEqual([]);
});

// Audit 1, row 15 (src/ui/item/focusHome.ts), on dev-menu's question, with the writes' hold at five seconds and the
// list held to its questions, so that the item the pass goes on to is a question too.
//
// In one column the item's screen stands in the list's place, and the row that opened it is gone: the item's
// question has the focus once the item is shown, and the page was scrolled by nothing for it.
//
// Beside a list the row stays, and nothing is done to the focus. What has it after a click is the engine's:
// Chromium and Firefox give it to the button pressed, the row's opener, and WebKit on a Mac gives a clicked
// button none, as Safari does, so that it stands on nothing. The keys do not go by it. The row is the selected
// one, by the page's own record; a Tab goes on from the row in every engine, to a control of the same row
// (WebKit keeps the place of the press as where Tab goes on from); J takes the pass on from the item, and the
// selection with it; and a digit answers the item on screen. So the answer below is made by its key there.
//
// Then an answer, by a press on its option in one column and by its digit beside a list: the next item is shown,
// and the strip offers its Undo. The Undo is given the focus and left there until the hold is over, so that it
// goes while it has the focus, with no move of the pass to follow it: the focus is then on the question of the
// item on screen, and never on nothing. (An Undo that is pressed is followed by the pass coming back to its item,
// which gave the question the focus before this.) The answer stands, recorded.
test("anItemOpenedInOnePaneAndAnUndoThatGoesLeaveTheFocusOnTheQuestion", async ({ page, guard, browserName }, info) => {
  const phone = info.project.name.endsWith("-phone");
  openForm("dev-menu");
  openForm("dev-permission");
  await openStream(page, HOLD_S);
  await expect(question(page, "dev-menu")).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(question(page, "dev-permission")).toBeVisible({ timeout: ROW_WAIT_MS });
  await onlyQuestions(page);
  const item = page.getByTestId("item"), ask = page.getByTestId("panel-question"), undo = page.getByTestId("strip-undo");
  // What has the focus, by its test id; `nothing` while the body has it.
  const focused = (): Promise<string> => page.evaluate(() => {
    const active = document.activeElement;
    return active === null || active === document.body ? "nothing" : active.getAttribute("data-testid") ?? active.tagName;
  });
  const id = await openItem(page, "dev-menu");
  if (phone) {
    await expect(ask, "the question of an item opened in the one pane has the focus").toBeFocused();
    expect(await page.evaluate(() => [window.scrollX, window.scrollY]), "the page was scrolled by nothing").toEqual([0, 0]);
  } else {
    const selected = (): Promise<string | null> => page.evaluate(() => document.querySelector('[data-testid="row"][data-selected="true"]')?.getAttribute("data-item") ?? null);
    expect(await selected(), "beside a list the row that opened the item is the selected one").toBe(id);
    expect(await focused(), "what has the focus after a click on the row's opener, which is the engine's to say").toBe(browserName === "webkit" ? "nothing" : "row-open");
    // Tab goes on from the row, to a control of the same row.
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.activeElement?.closest("li[data-item]")?.getAttribute("data-item") ?? null), "the row a Tab after the press comes to").toBe(id);
    // J takes the pass on from the item, once the item's keys are live (HAND_MS), and the selection goes with it. The item is then opened again by its row.
    await page.waitForTimeout(HAND_MS);
    await page.keyboard.press("j");
    await expect(item, "J took the pass on from the item").not.toHaveAttribute("data-item", id);
    expect(await selected(), "the selected row is the row of the item J came to").toBe(await item.getAttribute("data-item"));
    expect(await openItem(page, "dev-menu"), "dev-menu's item, opened again by its row").toBe(id);
    await page.waitForTimeout(HAND_MS);
  }

  // An answer: the pass goes on to another question, and the Undo, given the focus, goes with its hold.
  await expect(page.getByTestId("option").and(page.locator('[data-key="1"]'))).toBeEnabled({ timeout: WRITE_WAIT_MS });
  if (phone) await page.getByTestId("option").and(page.locator('[data-key="1"]')).click();
  else await page.keyboard.press("1");
  await expect(item, "the pass has gone on").not.toHaveAttribute("data-item", id);
  await expect(ask, "the item the pass came to asks a question").toHaveCount(1);
  await expect(undo).toBeVisible({ timeout: WRITE_WAIT_MS });
  await undo.focus();
  await expect(undo).toBeFocused();
  await expect(undo, "the Undo goes when its hold is over").toHaveCount(0, { timeout: HOLD_S * 1_000 + RECORDED_WAIT_MS });
  await expect.poll(focused, "the focus after the Undo went with the focus").toBe("panel-question");
  await expect(page.getByTestId("strip-line")).toHaveText("\u2713 Recorded", { timeout: RECORDED_WAIT_MS });
  await takeSelectReports(guard, browserName, 1);
});

// John's J115 (2026-12-02; the polish wave's audit 2, row 13; `returnStep` of src/ui/item/returnSends.ts), on the
// Reply of dev-menu's question, with the writes' hold at five seconds. The field tells a keyboard that its Return
// is Send. Return in the field does what a press on Send does there:
//
// - on an empty field, nothing, as the button cannot be pressed: the sheet stands, the field is empty still, with
//   no line break in it, and nothing is sent;
// - on a text of two lines, pasted, the refusal Send gives, under the field, the text kept and the sheet open;
// - Shift-Return is a line break;
// - on one line, the Reply, sent once: the sheet closes and the strip says so.
//
// The Reply is undone inside its hold.
test("returnInTheReplysFieldSendsAndDoesWhatSendDoesWhereSendCannot", async ({ page, profile }) => {
  openForm("dev-menu");
  const seen = watch(profile.context);
  await openStream(page, HOLD_S);
  const item = page.getByTestId("item"), sheet = page.getByTestId("sheet"), field = page.getByTestId("sheet-text"), refusal = page.getByTestId("sheet-line");
  const replies = (): unknown[] => seen.bodies("POST", "/reply").map((body) => member(body, "text"));
  const id = await openItem(page, "dev-menu");
  await expect(page.getByTestId("escape-reply")).toBeEnabled({ timeout: WRITE_WAIT_MS });
  await page.getByTestId("escape-reply").click();
  await expect(sheet).toHaveAttribute("data-sheet", "reply");
  await expect(field).toHaveAttribute("enterkeyhint", "send");
  // The sheet opens on the item's draft, where an earlier test left one.
  await field.fill("");

  // An empty field: Send cannot be pressed, and Return does nothing.
  await expect(page.getByTestId("sheet-send")).toBeDisabled();
  await field.press("Enter");
  await page.waitForTimeout(HAND_MS);
  await expect(sheet, "Return on an empty field closes no sheet").toHaveAttribute("data-sheet", "reply");
  await expect(field, "and puts no line break in it").toHaveValue("");
  await expect(refusal).toHaveCount(0);

  // Two lines: Return is refused as Send is, in the same place, and the text is kept.
  await field.fill("First line\nsecond line");
  await field.press("Enter");
  await expect(refusal).toHaveText("One line only: no line break or tab.");
  await expect(field).toHaveValue("First line\nsecond line");
  await expect(sheet).toHaveAttribute("data-sheet", "reply");

  // Shift-Return is a line break.
  await field.fill("One");
  await field.press("Shift+Enter");
  await expect(field).toHaveValue("One\n");
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(replies(), "nothing was sent by any of the three").toEqual([]);

  // One line: Return sends it, once.
  await field.fill(SENT_BY_RETURN);
  await field.press("Enter");
  await expect(page.getByTestId("strip-line")).toHaveText("Replied \u00B7 dev-menu");
  await expect(sheet).toHaveCount(0);
  await expect.poll(replies).toEqual([SENT_BY_RETURN]);
  await page.getByTestId("strip-undo").click();
  await expect(page.getByTestId("strip-undo")).toHaveCount(0, { timeout: WRITE_WAIT_MS });
  await expect(item).toHaveAttribute("data-item", id, { timeout: WRITE_WAIT_MS });
  expect(replies(), "one Reply was sent").toEqual([SENT_BY_RETURN]);
});

// The same for the letter sheet of dev-steward's question, on a device of the test's own (hera gives one device
// five typed operations at once). With a condition typed and no letter chosen, Send waits for a letter and says
// so, and Return in the field does nothing: the sheet stands, the condition as it was typed, and nothing is sent.
// With a letter chosen, Return in the field sends one answer, with the letter and the condition, by the screen's
// path, and the sheet closes. The answer is undone inside its hold. dev-steward's question is no row of the Inbox
// since J125 (John's word of 2026-12-03), so the case opens it by the link to its tag.
test("returnInTheLetterSheetsFieldSendsOnceALetterIsChosen", async ({ fresh }) => {
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("return"));
  await openStream(page, HOLD_S);
  const sheet = page.getByTestId("sheet"), field = page.getByTestId("sheet-text"), send = page.getByTestId("sheet-send");
  const answers = (): unknown[] => seen.bodies("POST", "/answer").map((body) => [member(body, "choice"), member(body, "condition"), member(body, "path")]);
  const id = await openByLink(page, STEWARD_QUESTION);
  await expect(page.getByTestId("escape-reply")).toBeEnabled({ timeout: WRITE_WAIT_MS });
  await page.getByTestId("escape-reply").click();
  await expect(sheet).toHaveAttribute("data-sheet", "condition");
  await expect(field).toHaveAttribute("enterkeyhint", "send");

  // No letter chosen: Send waits for one, and Return does nothing.
  await field.fill(CONDITION);
  await expect(send).toBeDisabled();
  await field.press("Enter");
  await page.waitForTimeout(NOTHING_SENT_MS);
  await expect(sheet, "Return closes no sheet while Send waits for a letter").toHaveAttribute("data-sheet", "condition");
  await expect(page.getByTestId("sheet-letter-reason")).toHaveText("Choose a letter first.");
  await expect(field).toHaveValue(CONDITION);
  expect(answers()).toEqual([]);

  // A letter chosen: Return in the field sends the letter and the condition, once.
  await page.locator('[data-testid="sheet-letter"][data-key="A"]').click();
  await expect(send).toBeEnabled();
  await field.press("Enter");
  await expect.poll(answers).toEqual([["A", CONDITION, "screen"]]);
  await expect(sheet).toHaveCount(0);
  // The screen went on from the question to an item of the Inbox. His Undo takes the answer back at hera and brings the screen back to the
  // question, with its options, though it is no row and no part of the pass (the Undo's return is for the item he un-answered, row or not; until
  // 2026-12-03 the screen stayed on the item it had gone on to).
  await expect(page.locator('[data-testid="item"][data-item="' + id + '"]'), "the screen went on from the question").toHaveCount(0);
  await page.getByTestId("strip-undo").click();
  await expect(page.getByTestId("item")).toHaveAttribute("data-item", id, { timeout: WRITE_WAIT_MS });
  await expect(page.getByTestId("item")).toHaveAttribute("data-bar", "options");
  await expect(page.getByTestId("strip-undo")).toHaveCount(0, { timeout: WRITE_WAIT_MS });
  await expect.poll(() => seen.responses("DELETE", "").filter((answer) => answer.status === 200).length, { message: "the hold of the answer, cancelled at hera", timeout: WRITE_WAIT_MS }).toBe(1);
  await expect(rowOf(page, id), "the question is a row no more than before").toHaveCount(0);
  expect(answers(), "one answer was sent").toEqual([["A", CONDITION, "screen"]]);
});

// One frame of a list as a row leaves it: the page's time; whether the row that leaves is in the page; where the
// row under it begins, null while that row is not drawn; whether an animation runs on that row; and whether a
// press on that row where it is drawn reaches it. And of the head of the list's first section, which is kept at
// the scroller's top while its rows pass under it (base.css's .run-head): how far its top stands from the
// scroller's, null where the list has none, and whether an animation runs on it.
interface SlidFrame { t: number; there: boolean; top: number | null; moving: boolean; takes: boolean; head: number | null; headMoving: boolean }

// In the page: from the next animation frame on, each frame's reading of the row of `gone` and of the row of
// `under`, kept under `window[name]` until it is taken (support/placed.ts says why a frame's callback reads what
// that frame shows).
function watchRows(p: { name: string; gone: string; under: string }): void {
  const frames: { t: number; there: boolean; top: number | null; moving: boolean; takes: boolean; head: number | null; headMoving: boolean }[] = [];
  Reflect.set(window, p.name, frames);
  const row = (id: string): Element | null => [...document.querySelectorAll('[data-testid="row"]')].find((one) => one.getAttribute("data-item") === id) ?? null;
  const read = (): void => {
    if (Reflect.get(window, p.name) !== frames) return;
    const under = row(p.under), box = under?.getBoundingClientRect() ?? null;
    // Whether a press on the row as it is drawn, a little under its top edge, reaches it.
    const takes = under !== null && box !== null && under.contains(document.elementFromPoint(box.left + box.width / 2, box.top + Math.min(12, box.height / 2)));
    const head = document.querySelector('[data-testid="stream"] .stream-list > .run-head'), scroller = head?.closest(".scroll") ?? null;
    frames.push({
      t: performance.now(), there: row(p.gone) !== null, top: box === null ? null : box.top, moving: under !== null && under.getAnimations().length > 0, takes,
      head: head === null || scroller === null ? null : head.getBoundingClientRect().top - scroller.getBoundingClientRect().top, headMoving: head !== null && head.getAnimations().length > 0,
    });
    requestAnimationFrame(read);
  };
  requestAnimationFrame(read);
}

// The frames of the list of `page` while `leave` takes the row of `gone` out of it, read until SLID_MS after the
// row has gone, with what stood before: where the row of `under` began, how tall the row of `gone` was, and where
// the list's scroller stood.
async function framesAs(page: Page, gone: string, under: string, leave: () => Promise<void>): Promise<{ frames: SlidFrame[]; top: number; height: number; scrolled: number[] }> {
  const scrolled = (): Promise<number> => page.getByTestId("stream").evaluate((list) => list.closest(".scroll")?.scrollTop ?? -1);
  const was = await rowOf(page, under).boundingBox(), left = await rowOf(page, gone).boundingBox(), before = await scrolled();
  if (was === null || left === null) throw new Error("the row that leaves or the row under it is not drawn");
  const name = "__slid" + String(Date.now());
  await page.evaluate(watchRows, { name, gone, under });
  await leave();
  await expect(rowOf(page, gone)).toHaveCount(0, { timeout: ROW_WAIT_MS + 30_000 });
  await page.waitForTimeout(SLID_MS);
  const frames = await page.evaluate((key): SlidFrame[] => {
    const kept: unknown = Reflect.get(window, key);
    Reflect.set(window, key, null);
    return Array.isArray(kept) ? kept.map((one: SlidFrame) => ({ t: one.t, there: one.there, top: one.top, moving: one.moving, takes: one.takes, head: one.head, headMoving: one.headMoving })) : [];
  }, name);
  return { frames, top: was.y, height: left.height, scrolled: [before, await scrolled()] };
}

// What every leaving has in common, slid or not: the row that left is in no frame after the first that is without
// it; nothing under it moved while it stood; the row under it ends exactly where the row's going leaves it, a
// row's height higher, with no animation left on it, and takes a press there; and the scroller stood still. The
// frames from the first without the row are given back, each by how far the row under it still stood from its end.
function afterItLeft(read: { frames: SlidFrame[]; top: number; height: number; scrolled: number[] }, what: string): { t: number; left: number; moving: boolean; takes: boolean }[] {
  const { frames, top, height } = read, end = top - height;
  const first = frames.findIndex((frame) => !frame.there);
  expect(first, what + ": a frame without the row that left").toBeGreaterThan(-1);
  expect(frames.slice(first).filter((frame) => frame.there), what + ": the frames that show the row again after it left").toEqual([]);
  for (const frame of frames.slice(0, first)) expect(Math.abs((frame.top ?? Number.NaN) - top), what + ": the row under it, while it stood, at " + String(frame.top)).toBeLessThanOrEqual(STILL_PX);
  const last = frames.at(-1);
  expect(Math.abs((last?.top ?? Number.NaN) - end), what + ": where the row under it ends, " + String(last?.top) + ", against a row's height over where it stood, " + String(end)).toBeLessThanOrEqual(STILL_PX);
  expect(last?.moving, what + ": no animation is left on the row under it").toBe(false);
  expect(last?.takes, what + ": a press on the row under it, at its end, reaches it").toBe(true);
  expect(read.scrolled[1], what + ": the scroller stands where it stood").toBe(read.scrolled[0]);
  const since = frames[first]?.t ?? 0;
  return frames.slice(first).map((frame) => ({ t: frame.t - since, left: (frame.top ?? Number.NaN) - end, moving: frame.moving, takes: frame.takes }));
}

// Each row of the list of `page` that is an item's, top to bottom: its item, and where it is drawn in the window.
function placesOf(page: Page): Promise<[string, number][]> {
  return page.locator('[data-testid="row"][data-item]').evaluateAll((rows) => rows.map((one): [string, number] => [one.getAttribute("data-item") ?? "", one.getBoundingClientRect().top]));
}

// John's J114 (2026-12-02; the polish wave's audit 1, rows 10 and 12; src/ui/look/slide.ts), on dev-menu's question,
// answered from its row, with the hold at five seconds: by its first option's button, a click and on a phone a tap.
//
// His own answer: the row is in no frame after the press's; the row under it is drawn from where it stood to a
// row's height higher, through places between, never back down, and stands at its end, with no animation left on
// it, before the list's settle time is over, so that what the stillness judges of a press is as before. On its
// way it takes no pointer: a press where it is drawn reaches nothing of it, so that the second press of a double
// click cannot open it by the part of it that passes under the pointer; at its end a press reaches it. The answer
// is undone, and the row comes back at the list's end, after every row that stood, none of which moves for it (the
// hard rule, J117, John's word of 2026-12-03: "Don't EVER insert new items above existing items"; until that day it
// came back where it had stood, and the rows under it went down again); the page loaded anew opens the list sorted, the
// row in its place (his Refresh sorted it until J147).
//
// The same answer for a reader who asked for less motion: the row under it is in two places only, where it stood
// and where it ends, and no animation is made. Undone again.
//
// And the question answered at its terminal, which is none of his presses on this page: the row goes, and the
// row under it is in those two places only.
test("theRowsUnderARowHeAnsweredSlideUpAndOnlyThen", async ({ page, profile }, info) => {
  test.setTimeout(240_000);
  const phone = info.project.name.endsWith("-phone");
  openForm("dev-menu");
  openForm("dev-permission");
  const seen = watch(profile.context);
  await openStream(page, HOLD_S);
  const menu = question(page, "dev-menu"), undo = page.getByTestId("strip-undo");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(question(page, "dev-permission")).toBeVisible({ timeout: ROW_WAIT_MS });
  await page.waitForTimeout(SECOND_WORD_MS);
  // A question that came while the list was shown stands under NEW, at the list's end (J91): the page loaded anew opens the list sorted, the
  // question in its section. (His Refresh sorted it until J147; there is none now.)
  await openListAnew(page);
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  const gone = (await menu.getAttribute("data-item")) ?? "";
  // The row under dev-menu's, whichever it is.
  const under = async (): Promise<string> => {
    const ids = await listedIds(page), next = ids[ids.indexOf(gone) + 1];
    if (next === undefined) throw new Error("no row stands under dev-menu's: " + JSON.stringify(ids));
    return next;
  };
  // dev-menu's row answered by its first option, once it and the row under it have stood their settle time.
  const answered = async (): Promise<void> => {
    const option = answersOf(menu).first();
    await expect(option).toBeEnabled({ timeout: WRITE_WAIT_MS });
    if (phone) return option.tap();
    // A mouse that has moved over the row since the row came to its place: the list's stillness takes no press of one that has not (stillness.ts's pointer).
    await menu.hover();
    await option.click();
  };
  // The answer taken back: the row comes back at the list's end, after the rows that stood, which stand where they stood (J117); and the page
  // loaded anew opens the list sorted, the row in its place, where it takes a press again.
  const undone = async (): Promise<void> => {
    const stood = await placesOf(page);
    await undo.click();
    await expect(menu).toBeVisible({ timeout: WRITE_WAIT_MS });
    await expect(undo).toHaveCount(0, { timeout: WRITE_WAIT_MS });
    const back = await placesOf(page);
    expect(back.map(([id]) => id), "the rows after his Undo: those that stood, in their order, and the row he answered after them").toEqual([...stood.map(([id]) => id), gone]);
    expect(back.slice(0, -1).filter(([, top], at) => Math.abs(top - (stood[at]?.[1] ?? Number.NaN)) > STILL_PX), "the rows his Undo moved").toEqual([]);
    await openListAnew(page);
    await expect(answersOf(menu).first()).toBeEnabled({ timeout: ROW_WAIT_MS });
    await menu.scrollIntoViewIfNeeded();
    await waitedOut(page, LIST_SETTLE_MS);
  };
  await menu.scrollIntoViewIfNeeded();
  await waitedOut(page, LIST_SETTLE_MS);

  // His own answer: the rows under it slide.
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const slid = afterItLeft(await framesAs(page, gone, await under(), answered), "his answer");
  const between = slid.filter((frame) => frame.left > 1 && frame.left < (slid[0]?.left ?? 0) - 1);
  expect(between.length, "the frames that show the row under it between where it stood and where it ends, of " + JSON.stringify(slid.slice(0, 8))).toBeGreaterThan(0);
  for (const [at, frame] of slid.entries()) expect(frame.left, "the row under it never goes back down, at frame " + String(at)).toBeLessThanOrEqual((slid[at - 1]?.left ?? frame.left) + STILL_PX);
  expect(slid.filter((frame) => frame.t > LIST_SETTLE_MS && (frame.moving || frame.left > STILL_PX)), "the frames past the list's settle time in which the row under it still moves").toEqual([]);
  // On its way the row takes no pointer: a press where it is drawn reaches nothing of it, in every frame of the slide.
  expect(slid.filter((frame) => frame.moving).length, "the frames in which the row under it slides").toBeGreaterThan(0);
  expect(slid.filter((frame) => frame.moving && frame.takes), "the frames of the slide in which a press reaches the row under it").toEqual([]);
  expect(SLIDE_MS).toBeLessThan(LIST_SETTLE_MS);
  await expect.poll(() => seen.responses("POST", "/answer").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  await undone();

  // The same, for a reader who asked for less motion: one step, as before.
  await page.emulateMedia({ reducedMotion: "reduce" });
  const stepped = afterItLeft(await framesAs(page, gone, await under(), answered), "his answer, with less motion asked for");
  expect(stepped.filter((frame) => frame.moving || frame.left > STILL_PX), "the frames in which the row under it is anywhere but at its end").toEqual([]);
  await expect.poll(() => seen.responses("POST", "/answer").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202, 202]);
  await undone();

  // Answered at its terminal, by no press of his on this page, and with no pointer on the list: the row leaves by itself (J147; the screen's
  // sweep), in no frame a row of what was, and the row under it is in two places only, where it stood and a row's height higher, with nothing
  // animated: a slide is the answer to his own press, and to nothing else. (Until J147 the row stood as it was until his Refresh.)
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await leaveTheList(page);
  const taken = await framesAs(page, gone, await under(), answerMenuInThePane);
  expect(taken.frames.length, "the frames read while hera took the row").toBeGreaterThan(2);
  const stands = (frame: SlidFrame, at: number): boolean => Math.abs((frame.top ?? Number.NaN) - at) <= STILL_PX;
  expect(taken.frames.filter((frame) => frame.moving || !(stands(frame, taken.top) || stands(frame, taken.top - taken.height))).map((frame) => [frame.t, frame.top, frame.moving]),
    "the frames in which the row under it is animated, or anywhere but where it stood and a row's height higher").toEqual([]);
  expect(taken.frames.filter((frame) => frame.there && !stands(frame, taken.top)).length, "the frames in which the row under it has moved while the row hera took still stands").toBe(0);
  expect(stands(taken.frames.at(-1) ?? taken.frames[0]!, taken.top - taken.height), "whether the row under it ends a row's height higher").toBe(true);
  expect(taken.scrolled[1], "the scroller stands where it stood").toBe(taken.scrolled[0]);
  await expect(page.locator('[data-testid="row"][data-was="' + gone + '"]'), "a row of what was, where the row stood").toHaveCount(0);
  expect(seen.responses("POST", "/answer"), "the page sent its two answers, and no third").toHaveLength(2);
});

// How much longer than its scroller the list is made for the case below, in CSS pixels: less than any row's height, so that the list fits its scroller
// once a row has left it; and how far that case scrolls the list up by hand.
const OVER_PX = 48, UP_PX = 40;

// The list of `page` as the case below reads it: where its scroller stands, how long it is and how much of it is shown, how tall its content is by
// itself, which a scroller that shows all of it does not say, how tall the room held at the list's foot is and whether anything is drawn in it, where
// each row is drawn in the window, by its item, and the list's tools with them, and where the foot band is.
interface ListRead { scrolled: number; height: number; shown: number; content: number; room: number; drawn: string[]; tops: Record<string, number>; band: number | null }

function readList(page: Page): Promise<ListRead> {
  return page.getByTestId("stream").evaluate((list): ListRead => {
    const scroller = list.closest(".scroll"), room = list.querySelector(":scope > .stream-held");
    if (scroller === null || !(room instanceof HTMLElement)) throw new Error("the list has no scroller, or no room at its foot");
    const box = room.getBoundingClientRect(), style = getComputedStyle(room), drawn: string[] = [];
    if (room.childNodes.length > 0) drawn.push("holds " + String(room.childNodes.length) + " nodes");
    if (style.backgroundColor !== "rgba(0, 0, 0, 0)" || style.backgroundImage !== "none") drawn.push("a ground " + style.backgroundColor + " " + style.backgroundImage);
    if (style.borderTopWidth !== "0px" || style.borderBottomWidth !== "0px" || style.outlineStyle !== "none" || style.boxShadow !== "none") drawn.push("an edge");
    if (Math.abs(box.bottom - (list.getBoundingClientRect().bottom)) > 0.5) drawn.push("something under it in the list's screen");
    const tops: Record<string, number> = {};
    for (const row of list.querySelectorAll('[data-testid="row"]')) tops[row.getAttribute("data-item") ?? ""] = row.getBoundingClientRect().top;
    // The list's tools stand over every row, and scroll with the rows: they are read as a row is, under a name no item has.
    tops["the tools"] = list.querySelector(":scope > .stream-tools")?.getBoundingClientRect().top ?? Number.NaN;
    return {
      scrolled: scroller.scrollTop, height: scroller.scrollHeight, shown: scroller.clientHeight,
      content: list.getBoundingClientRect().bottom - scroller.getBoundingClientRect().top + scroller.scrollTop + Number.parseFloat(getComputedStyle(scroller).paddingBottom),
      room: box.height, drawn, tops,
      band: document.querySelector('[data-testid="foot-band"]')?.getBoundingClientRect().top ?? null,
    };
  });
}

// The rows of `now` that are drawn elsewhere than in `before`, each by more than STILL_PX off `by` pixels lower: none where every row stands where it stood.
function offPlace(before: ListRead, now: ListRead, by = 0): string[] {
  return Object.entries(now.tops).filter(([id, top]) => Math.abs(top - ((before.tops[id] ?? Number.NaN) + by)) > STILL_PX)
    .map(([id, top]) => id + " at " + String(top) + ", stood at " + String(before.tops[id]));
}

// The list keeps its extent when a row he dealt with leaves it (src/ui/look/extent.ts; the browser pass of 2026-12-02 on stable.spec's foot-band case,
// where a list scrolled to its end was brought back by its browser at his answer: the rows over the answered one came down, nothing slid, and his Undo
// put the row back into a list that stood elsewhere). On dev-menu's question answered from its row, with the hold at five seconds, two joined polls
// above it, in a window made so short that the list is OVER_PX longer than its scroller, and scrolled to its end.
//
// His answer: the scroller stands where it stood, and was scrolled by nothing meanwhile; nothing over the answered row moves, the list's tools and each
// row before it; the row under it slides up a row's height, as in a list at rest (J114), and ends there; the list is as long as it was, by the room at
// its foot, in which nothing is drawn; and the foot band is where it was. His Undo: the row comes back at the list's end and no row that stood moves for
// it (the hard rule, J117, John's word of 2026-12-03; until then every row went back to where it stood before the answer); the page loaded anew then
// opens the list sorted (his Refresh did until J147), and scrolled to its end again every row stands where it stood before the answer, with no room held.
//
// Answered again, and the list scrolled up by hand: every row is drawn lower by exactly what was scrolled, the room is shorter by as much, and the list
// ends at the foot of what is shown, so that it scrolls no further down than it stands. At its top the list fits its scroller. Undone again.
//
// And the question answered at its terminal, with the list at its end: nothing is held for a row the gateway takes, and the scroller is brought back, as before.
test("aRowHeAnsweredAtTheListsEndMovesNoRowOverItAndHisUndoPutsItBackAtTheEnd", async ({ fresh }, info) => {
  test.setTimeout(240_000);
  const phone = info.project.name.endsWith("-phone");
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("extent"));
  const whole = page.viewportSize();
  if (whole === null) throw new Error("the page has no viewport of its own to change");
  // Two polls stand above the fleet's questions, so that dev-menu's row is not the first of what is seen: where the top row of a scrolled list goes, a
  // browser that anchors its scrolling (Chromium, Firefox) scrolls the list back to hold what is seen in place, here as in a list of any length (slide.ts).
  const end = await longStream(page, 0, POLLS_ABOVE);
  try {
    openForm("dev-menu");
    openForm("dev-permission");
    await openStream(page, HOLD_S);
    const menu = question(page, "dev-menu"), undo = page.getByTestId("strip-undo"), scroller = page.getByTestId("stream").locator("xpath=..");
    await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
    await expect(question(page, "dev-permission")).toBeVisible({ timeout: ROW_WAIT_MS });
    await page.waitForTimeout(SECOND_WORD_MS);
    // The page loaded anew opens the list sorted: the fleet's questions, which came while the list was shown, in their section.
    await openListAnew(page);
    await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
    const gone = (await menu.getAttribute("data-item")) ?? "";
    // What stands over dev-menu's row: the list's tools, and each row before it, the two polls among them.
    const ids = await listedIds(page), under = ids[ids.indexOf(gone) + 1], over = ["the tools", ...ids.slice(0, ids.indexOf(gone))];
    if (under === undefined || over.length <= POLLS_ABOVE) throw new Error("no row stands under dev-menu's, or the polls do not stand over it: " + JSON.stringify(ids));
    await page.emulateMedia({ reducedMotion: "no-preference" });

    // The window made so short that the list is OVER_PX longer than its scroller; and the list scrolled to its end, dev-menu's answer in view.
    const fit = await readList(page);
    await page.setViewportSize({ width: whole.width, height: Math.round(whole.height - (fit.shown - fit.content) - OVER_PX) });
    // The frame is drawn again for the window's new height, and the list with it, at its top: the list is scrolled once that has had its time.
    await waitedOut(page, LIST_SETTLE_MS);
    const toTheEnd = async (): Promise<void> => {
      await scroller.evaluate((one) => { one.scrollTop = one.scrollHeight; });
      await waitedOut(page, LIST_SETTLE_MS);
    };
    await toTheEnd();
    const stood = await readList(page);
    expect([Math.abs(stood.scrolled - OVER_PX) <= 1, stood.height - stood.shown, stood.room], "the list at its end, " + String(stood.scrolled) + ", OVER_PX longer than its scroller, with nothing held")
      .toEqual([true, stood.scrolled, 0]);
    await expect(answersOf(menu).first()).toBeInViewport({ ratio: 1 });
    const tall = (await rowOf(page, gone).boundingBox())?.height ?? Number.NaN;
    expect(tall, "dev-menu's row is taller than the list is longer than its scroller").toBeGreaterThan(OVER_PX);

    const answered = async (): Promise<void> => {
      const option = answersOf(menu).first();
      await expect(option).toBeEnabled({ timeout: WRITE_WAIT_MS });
      if (phone) return option.tap();
      await menu.hover();
      await option.click();
    };
    // His Undo: the row is back at the list's end, after every row that stood, and none of those is drawn elsewhere than it was (J117). Then the
    // page is loaded anew, a fresh open, which sorts the row into its place; the list stands at its top after it.
    const undone = async (): Promise<void> => {
      const was = await placesOf(page);
      await undo.click();
      await expect(menu).toBeVisible({ timeout: WRITE_WAIT_MS });
      await expect(undo).toHaveCount(0, { timeout: WRITE_WAIT_MS });
      const now = await placesOf(page);
      expect(now.map(([id]) => id), "the rows after his Undo: those that stood, in their order, and the row he answered after them").toEqual([...was.map(([id]) => id), gone]);
      expect(now.slice(0, -1).filter(([, top], at) => Math.abs(top - (was[at]?.[1] ?? Number.NaN)) > STILL_PX), "the rows his Undo moved").toEqual([]);
      await openListAnew(page);
      await expect(answersOf(menu).first()).toBeEnabled({ timeout: ROW_WAIT_MS });
      await waitedOut(page, LIST_SETTLE_MS);
    };
    // How often the list's scroller was scrolled since this was asked the last time.
    const scrolls = (): Promise<number> => scroller.evaluate((one) => {
      const count = Number(one.getAttribute("data-test-scrolls") ?? "-1");
      if (count < 0) one.addEventListener("scroll", () => one.setAttribute("data-test-scrolls", String(Number(one.getAttribute("data-test-scrolls") ?? "0") + 1)));
      one.setAttribute("data-test-scrolls", "0");
      return Math.max(0, count);
    });
    await scrolls();

    // His answer: the scroller stands, the row under the answered one slides up a row's height, and no row over it moves.
    const slid = afterItLeft(await framesAs(page, gone, under, answered), "his answer at the list's end");
    expect(slid.filter((frame) => frame.moving).length, "the frames in which the row under it slides").toBeGreaterThan(0);
    expect(slid.filter((frame) => frame.left > 1 && frame.left < (slid[0]?.left ?? 0) - 1).length, "the frames that show the row under it between where it stood and where it ends").toBeGreaterThan(0);
    const held = await readList(page);
    expect(await scrolls(), "the times the list was scrolled by his answer").toBe(0);
    expect(held.scrolled, "the scroller stands where it stood").toBe(stood.scrolled);
    expect(offPlace(stood, held).filter((line) => over.some((id) => line.startsWith(id + " "))), "what stands over the answered row and moved, of " + JSON.stringify(over)).toEqual([]);
    expect(Math.abs((held.tops[under] ?? Number.NaN) - ((stood.tops[under] ?? Number.NaN) - tall)), "how far the row under it ends from a row's height over where it stood").toBeLessThanOrEqual(STILL_PX);
    // The list is as long as what is shown of it, by the room at its foot, a row's height less what the list still had under its scroller; nothing is drawn in the room.
    expect(held.room, "the room held at the list's foot").toBeGreaterThanOrEqual(tall - 1);
    expect(held.room, "the room held at the list's foot").toBeLessThanOrEqual(tall + SLACK_PX + 1);
    expect(held.height - (held.scrolled + held.shown), "how much longer the list is than what is shown of it").toBeGreaterThanOrEqual(0);
    expect(held.height - (held.scrolled + held.shown), "how much longer the list is than what is shown of it").toBeLessThanOrEqual(SLACK_PX + 1);
    expect(held.drawn, "what is drawn in the room").toEqual([]);
    expect(held.band, "the foot band").toBe(stood.band);
    await expect.poll(() => seen.responses("POST", "/answer").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);

    // His Undo and a list opened anew, and the list scrolled to its end again: every row where it stood before the answer, the scroller too, and the room let go.
    await undone();
    await toTheEnd();
    await scrolls();
    const back = await readList(page);
    expect(offPlace(stood, back), "the rows that stand elsewhere after his Undo than before his answer").toEqual([]);
    expect(Object.keys(back.tops).sort(), "the rows after his Undo").toEqual(Object.keys(stood.tops).sort());
    expect([back.scrolled, back.height, back.room, back.band], "the scroller, the list's length, the room and the band after his Undo").toEqual([stood.scrolled, stood.height, 0, stood.band]);

    // Answered again, and scrolled up by hand: each row is drawn lower by what was scrolled and by no more, and the room is shorter by as much.
    await answered();
    await expect(rowOf(page, gone)).toHaveCount(0, { timeout: WRITE_WAIT_MS });
    await page.waitForTimeout(SLID_MS);
    const again = await readList(page);
    expect([again.scrolled, Math.abs(again.room - held.room) <= 1], "the scroller and the room at his second answer").toEqual([stood.scrolled, true]);
    await scroller.evaluate((one, up) => { one.scrollBy(0, -up); }, UP_PX);
    await expect.poll(async () => (await readList(page)).room, { message: "the room once the list is scrolled up" }).toBeLessThan(again.room);
    const up = await readList(page);
    expect(up.scrolled, "the scroller, scrolled up by hand").toBe(stood.scrolled - UP_PX);
    expect(offPlace(again, up, UP_PX), "the rows that are not drawn lower by exactly what was scrolled").toEqual([]);
    expect(Math.abs(again.room - up.room - UP_PX), "how far the room is from being shorter by what was scrolled").toBeLessThanOrEqual(1);
    expect(up.height - (up.scrolled + up.shown), "how much longer the list is than what is shown of it, scrolled up").toBeGreaterThanOrEqual(0);
    expect(up.height - (up.scrolled + up.shown), "how much longer the list is than what is shown of it, scrolled up").toBeLessThanOrEqual(SLACK_PX + 1);
    expect([up.drawn, up.band], "what is drawn in the room, and the band").toEqual([[], stood.band]);
    // Scrolled down as far as it goes: no further than it stood, but for the slack; the room grows by no scroll.
    await scroller.evaluate((one) => { one.scrollBy(0, 400); });
    await waitedOut(page, 0);
    const down = await readList(page);
    expect(down.scrolled - up.scrolled, "how far the list scrolls down again").toBeLessThanOrEqual(SLACK_PX + 1);
    expect(down.room, "the room after a scroll down").toBeLessThanOrEqual(up.room);
    // At its top the list fits its scroller: nothing is left to scroll.
    await scroller.evaluate((one) => { one.scrollTop = 0; });
    await expect.poll(async () => { const at = await readList(page); return at.height - at.shown; }, { message: "what the list has under its scroller, at its top" }).toBeLessThanOrEqual(SLACK_PX + 1);
    await expect.poll(() => seen.responses("POST", "/answer").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202, 202]);
    await undone();
    const top = await readList(page);
    expect(offPlace(stood, top, stood.scrolled), "the rows that stand elsewhere in the list after his second Undo than before his first answer").toEqual([]);
    expect([top.scrolled, top.height, top.room], "the scroller, the list's length and the room after his second Undo").toEqual([0, stood.height, 0]);

    // Answered at its terminal, with the list at its end and a mouse at rest on the row under it: the row stands as it was, a row of what was
    // (John's word of 2026-12-03; since J147 for as long as a pointer rests on it or under it), so the list is as long as it was, nothing is
    // held for it, and the scroller stands where it stood.
    await toTheEnd();
    expect((await readList(page)).scrolled, "the list at its end again").toBe(stood.scrolled);
    const rests = await rowOf(page, under).boundingBox();
    if (rests === null) throw new Error("the row under dev-menu's is not drawn");
    await page.mouse.move(rests.x + ROW_START.x, rests.y + ROW_START.y);
    await answerMenuInThePane();
    await expect(rowOf(page, gone)).toHaveCount(0, { timeout: ROW_WAIT_MS + 30_000 });
    await expect(page.locator('[data-testid="row"][data-was="' + gone + '"]'), "the row of what was, where the row stood").toHaveCount(1);
    await waitedOut(page, LIST_SETTLE_MS);
    const taken = await readList(page);
    expect([taken.room, taken.scrolled, taken.height], "the room, the scroller and the list's length once the gateway took the row").toEqual([0, stood.scrolled, stood.height]);
    expect(seen.responses("POST", "/answer"), "the page sent its two answers, and no third").toHaveLength(2);
  } finally {
    await page.setViewportSize(whole);
    await end();
  }
});

// J114 where the list is scrolled and a section's head is kept at its scroller's top (the stream's sections are one
// list, each head a row of it that stays at the top while its section's rows pass under it): dev-menu's question
// answered from its row, in a list made longer than its scroller by joined notices, with two joined polls above
// the question, and scrolled past the head of its first section until the question's row stands just under it. The rows under the answered row slide up as they do in a list at rest; the head
// stands at the scroller's top in every frame, before the press, through the slide and after it, and no animation
// is made on it: a head that is kept there came to stand no higher, and the slide draws only what did. The
// scroller stands where it was scrolled to. The answer is undone.
test("aHeadKeptAtTheListsTopStaysThereWhileTheRowsUnderItSlideUp", async ({ fresh }, info) => {
  test.setTimeout(240_000);
  const phone = info.project.name.endsWith("-phone");
  const { page } = await pairIn(fresh, uniqueName("slides"));
  // Two polls stand above the fleet's questions. A browser that anchors its scrolling (Chromium, Firefox) holds what is seen of a scrolled list in place
  // when the row at its top goes, by scrolling the list back by that row's height; the list's scroller then stands elsewhere, and nothing slides (slide.ts).
  // With rows above the answered one, what is anchored stays, and the scroller with it.
  const end = await longStream(page, MANY_NOTICES, POLLS_ABOVE);
  try {
    openForm("dev-menu");
    openForm("dev-permission");
    await openStream(page, HOLD_S);
    const menu = question(page, "dev-menu"), undo = page.getByTestId("strip-undo");
    await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
    await expect(question(page, "dev-permission")).toBeVisible({ timeout: ROW_WAIT_MS });
    await expect.poll(() => page.getByTestId("row").count(), { message: "the rows of the long list", timeout: ROW_WAIT_MS }).toBeGreaterThan(MANY_NOTICES);
    await page.waitForTimeout(SECOND_WORD_MS);
    // The page loaded anew opens the list sorted: a question that came while the list was shown is in the list's first section (J91), over the notices.
    await openListAnew(page);
    await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
    await expect.poll(() => page.getByTestId("row").count(), { message: "the rows of the long list, opened anew", timeout: ROW_WAIT_MS }).toBeGreaterThan(MANY_NOTICES);
    const gone = (await menu.getAttribute("data-item")) ?? "";
    const ids = await listedIds(page), under = ids[ids.indexOf(gone) + 1];
    if (under === undefined) throw new Error("no row stands under dev-menu's: " + JSON.stringify(ids));
    // The list scrolled past the head of its first section, so far that the head is kept at the scroller's top and dev-menu's row stands in view under it,
    // wherever in its section the row is: a press on it then scrolls nothing. The list has far more under it than the scroller shows.
    const scrolledTo = await menu.evaluate((row, past) => {
      const head = row.closest(".stream-list")?.querySelector(":scope > .run-head") ?? null, scroller = row.closest(".scroll");
      if (head === null || scroller === null) throw new Error("the list has no head, or stands in no scroller");
      const frame = scroller.getBoundingClientRect(), natural = (one: Element): number => one.getBoundingClientRect().top - frame.top + scroller.scrollTop;
      scroller.scrollTop = Math.max(natural(head) + past, natural(row) - head.getBoundingClientRect().height - past);
      return { top: scroller.scrollTop, room: scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop };
    }, PAST_THE_HEAD_PX);
    expect(scrolledTo.top, "the list is scrolled").toBeGreaterThanOrEqual(PAST_THE_HEAD_PX);
    expect(scrolledTo.room, "the list has more under it than a row's height, so that it stays where it is scrolled to").toBeGreaterThan(400);
    await waitedOut(page, LIST_SETTLE_MS);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const read = await framesAs(page, gone, under, async () => {
      const option = answersOf(menu).first();
      await expect(option).toBeEnabled({ timeout: WRITE_WAIT_MS });
      if (phone) return option.tap();
      await menu.hover();
      await option.click();
    });
    expect(read.scrolled, "the scroller stands where it was scrolled to, " + String(scrolledTo.top) + ", before the press and after the slide").toEqual([scrolledTo.top, scrolledTo.top]);
    const slid = afterItLeft(read, "his answer in a scrolled list");
    expect(slid.filter((frame) => frame.moving).length, "the frames in which the row under it slides").toBeGreaterThan(0);
    expect(slid.filter((frame) => frame.left > 1 && frame.left < (slid[0]?.left ?? 0) - 1).length, "the frames that show the row under it between where it stood and where it ends").toBeGreaterThan(0);
    // The head, in every frame read: at the scroller's top, with no animation on it.
    expect(read.frames.length, "the frames read").toBeGreaterThan(0);
    expect(read.frames.filter((frame) => frame.head === null || Math.abs(frame.head) > STILL_PX || frame.headMoving).map((frame) => ({ head: frame.head, moving: frame.headMoving })),
      "the frames in which the head is anywhere but at the scroller's top, or is animated").toEqual([]);
    await undo.click();
    await expect(menu).toBeVisible({ timeout: WRITE_WAIT_MS });
    await expect(undo).toHaveCount(0, { timeout: WRITE_WAIT_MS });
  } finally {
    await end();
  }
});
