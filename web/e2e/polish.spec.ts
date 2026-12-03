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
import { uniqueName } from "./support/gateway";
import { HAND_MS, itemWrites, join, longStream, open, openItem, openStream, question, ROW_WAIT_MS, rowOf, watch, WRITE_WAIT_MS } from "./support/page";

// What a test types into a Reply that it never sends.
const TYPED = "Kept in the sheet";
// How many notices a test joins to its page's syncs (support/page.ts, longStream).
const NOTICES = 3;
// How far a box may stand from where it stood and count as still: a box's edges fall between pixels.
const STILL_PX = 0.5;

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
