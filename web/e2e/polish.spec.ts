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
import type { Locator } from "@playwright/test";
import { fixture } from "../test/support/node";
import { expect, pairIn, test } from "./fixtures";
import { digestOf, objectOf } from "./support/digest";
import { readEnv } from "./support/env";
import { openForm } from "./support/fleet";
import { openGallery } from "./support/gallery";
import { uniqueName } from "./support/gateway";
import {
  FRAMES_MS, HAND_MS, HOLD_S, itemWrites, join, letPass, LIST_SETTLE_MS, longStream, member, noticeSaid, onlyQuestions, open, openItem, openStream, question, RECORDED_WAIT_MS, ROW_START, ROW_WAIT_MS, rowOf,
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
// the list moves. Nothing is written to any item. (The filter's parts with nothing to choose are held without a
// browser, test/ui/reason.test.ts: the fixture fleet offers a choice for every part.)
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

// The same, for the letter sheet of a steward's question, a wire sample joined to the page's syncs: its Send,
// before a letter is chosen, names the line under the letters, `Choose a letter first.`; a letter chosen empties
// it, and neither the options under it, nor the field, nor Send moves. Nothing is written to any item.
test("theLetterSheetsSendSaysWhyItCannotBePressedAndALetterMovesNothing", async ({ fresh }) => {
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("unchosen"));
  const read: unknown = JSON.parse(fixture("steward-ready"));
  const steward = objectOf(read), stewardId = String(steward["id"]);
  const end = await join(page, [{ ...steward, display_digest: await digestOf({ item: steward }) }]);
  try {
    await openStream(page);
    await open(page, rowOf(page, stewardId));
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
// question has the focus once the item is shown, and the page was scrolled by nothing for it. Beside a list the
// row that opened the item keeps the focus, as before.
//
// Then an answer, by its option: the next item is shown, and the strip offers its Undo. The Undo is given the
// focus and left there until the hold is over, so that it goes while it has the focus, with no move of the pass
// to follow it: the focus is then on the question of the item on screen, and never on nothing. (An Undo that is
// pressed is followed by the pass coming back to its item, which gave the question the focus before this.) The
// answer stands, recorded.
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
    expect(await focused(), "beside a list the row that opened the item keeps the focus").toBe("row-open");
  }

  // An answer: the pass goes on to another question, and the Undo, given the focus, goes with its hold.
  await expect(page.getByTestId("option").and(page.locator('[data-key="1"]'))).toBeEnabled({ timeout: WRITE_WAIT_MS });
  await page.getByTestId("option").and(page.locator('[data-key="1"]')).click();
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
// path, and the sheet closes. The answer is undone inside its hold.
test("returnInTheLetterSheetsFieldSendsOnceALetterIsChosen", async ({ fresh }) => {
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("return"));
  await openStream(page, HOLD_S);
  const sheet = page.getByTestId("sheet"), field = page.getByTestId("sheet-text"), send = page.getByTestId("sheet-send");
  const answers = (): unknown[] => seen.bodies("POST", "/answer").map((body) => [member(body, "choice"), member(body, "condition"), member(body, "path")]);
  const id = await openItem(page, "dev-steward");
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
  await page.getByTestId("strip-undo").click();
  await expect(page.getByTestId("item")).toHaveAttribute("data-item", id, { timeout: WRITE_WAIT_MS });
  await expect(page.getByTestId("strip-undo")).toHaveCount(0, { timeout: WRITE_WAIT_MS });
  expect(answers(), "one answer was sent").toEqual([["A", CONDITION, "screen"]]);
});
