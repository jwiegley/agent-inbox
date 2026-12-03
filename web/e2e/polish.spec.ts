// What the polish wave's behaviour fixes do in a browser (2026-12-02; the
// audits against Google's Modern Web Guidance, by their rows). Each test
// names its row. The two of the wave that need a long list stand in
// stream.spec.ts, and the Fleet's return in fleet.spec.ts.
//
// - Audit 2, row 8: a sheet closes by a press on its scrim, which presses
//   nothing of the page behind it, and by no text selection dragged out of
//   its field and let go over the scrim.
//
// The run has one fleet, which the projects use one after another: each test
// that needs a question asks for it first (`openForm`), and ends with
// nothing written, or with its own write settled.
import { expect, test } from "./fixtures";
import { readEnv } from "./support/env";
import { openForm } from "./support/fleet";
import { HAND_MS, itemWrites, openItem, openStream, question, ROW_WAIT_MS, watch, WRITE_WAIT_MS } from "./support/page";

// What a test types into a Reply that it never sends.
const TYPED = "Kept in the sheet";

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
