// What the browser cases of pi-warden's two items share (e2e/warden-hold.spec.ts, a call held with no dialog;
// e2e/warden-dialog.spec.ts, its approval dialog): the session's rows, a device at the stream, the row of a
// protected question with its two answers, a press, hera's receipt, the command's block, the reach of the
// screen's controls, and hera's Auto-approve.
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { expect, pairIn } from "../fixtures";
import { openSettings, toTheStream } from "./appPage";
import { uniqueName } from "./gateway";
import { live, openStream, RECORDED_WAIT_MS } from "./page";
import { WARDEN } from "./warden";

// How long hera is given to read a held call off the session's record, and its dialog off its pane, and to let go of a row.
export const HOLD_WAIT_MS = 90_000;
// How long she is given to answer and to see the answer in the record, after the device's hold of 5 s, and to say what came of it.
export const RECEIPT_WAIT_MS = 5_000 + 30_000 + RECORDED_WAIT_MS;

// The rows of the list that are dev-warden's items, of any kind.
export function wardenRows(page: Page): Locator {
  return page.locator('[data-testid="row"][data-item]').filter({ has: page.getByTestId("row-title").and(page.getByText(WARDEN, { exact: true })) });
}

// A device of the test's own, paired in `fresh`, at the stream, live, whose list holds no row of dev-warden's.
export async function atTheStream(fresh: BrowserContext): Promise<Page> {
  const { page } = await pairIn(fresh, uniqueName("warden"));
  await openStream(page);
  await expect(wardenRows(page), "no question of dev-warden's stands from before").toHaveCount(0, { timeout: HOLD_WAIT_MS });
  return page;
}

// The session's row, once hera has read its question: the one row of the session's, a protected poll's under its `!`, whose line is `line`; its
// buttons the two answers `labels`, each an answer of its key in the danger's outline, inside the row; and the page no wider than its window.
export async function wardenRow(page: Page, line: string, labels: readonly [string, string]): Promise<Locator> {
  const row = wardenRows(page);
  await expect(row, "hera reads the question, and its item is the session's one row: no chat row beside it").toHaveCount(1, { timeout: HOLD_WAIT_MS });
  await expect(row).toHaveAttribute("data-kind", "poll");
  await expect(row.getByTestId("row-bang")).toHaveCount(1);
  await expect(row.getByTestId("row-open")).toHaveAccessibleName(/^Poll, blocking, protected, dev-warden, /);
  expect(await row.getByTestId("row-line").textContent(), "the row's line").toBe(line);
  const buttons = row.getByTestId("row-options").getByRole("button");
  await expect(buttons).toHaveText([...labels]);
  expect(await buttons.evaluateAll((all) => all.map((one) => [one.className, one.getAttribute("data-action")])), "the row's answers, each of the danger's outline")
    .toEqual([["btn btn--danger", "answer:1"], ["btn btn--danger", "answer:2"]]);
  const fits = await row.evaluate((own) => {
    const box = own.getBoundingClientRect();
    const inside = [...own.querySelectorAll('[data-testid="row-options"] button')].every((button) => {
      const at = button.getBoundingClientRect();
      return at.width > 0 && at.left >= box.left && at.right <= box.right + 0.5;
    });
    return [inside, document.documentElement.scrollWidth <= document.documentElement.clientWidth];
  });
  expect(fits, "the answers inside their row, and no scroll sideways").toEqual([true, true]);
  return row;
}

// A press: a finger's tap in the phone projects, a mouse's click in the others; with `force`, on a control that takes none.
export async function press(control: Locator, phone: boolean, force: boolean = false): Promise<void> {
  if (phone) await control.tap({ force });
  else await control.click({ force });
}

// hera's receipt of an answer that went: `\u2713 Recorded`, in the tone of a success.
export async function recorded(page: Page): Promise<void> {
  await expect(page.getByTestId("strip-line")).toHaveText("\u2713 Recorded", { timeout: RECEIPT_WAIT_MS });
  await expect(page.getByTestId("strip")).toHaveAttribute("data-tone", "success");
}

// The page no wider than its window; and each of `controls`, brought into the window, stands whole inside it, with nothing over its middle.
export async function inReach(page: Page, controls: readonly Locator[]): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), "the page scrolls nowhere sideways").toBe(true);
  for (const control of controls) {
    await control.scrollIntoViewIfNeeded();
    const stands = await control.evaluate((own) => {
      const box = own.getBoundingClientRect(), over = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return [box.left >= 0 && box.right <= window.innerWidth, box.top >= 0 && box.bottom <= window.innerHeight, over !== null && own.contains(over)];
    });
    expect(stands, "a control of the screen inside the window's width, inside its height, and under no other part").toEqual([true, true, true]);
  }
}

// The command's block holds `command` to the character, wrapped inside itself: no wider than its own box, which stands inside the window, on at least `lines` lines.
export async function commandWhole(page: Page, command: string, lines: number): Promise<void> {
  const block = page.getByTestId("panel-command");
  expect(await block.textContent(), "the command, whole").toBe(command);
  const drawn = await block.evaluate((own) => {
    const box = own.getBoundingClientRect(), range = document.createRange();
    range.selectNodeContents(own);
    return { wraps: own.scrollWidth <= own.clientWidth, inside: box.left >= 0 && box.right <= window.innerWidth, lines: new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size };
  });
  expect([drawn.wraps, drawn.inside], "the block as wide as its words wrapped, inside the window").toEqual([true, true]);
  expect(drawn.lines, "the lines that the command is drawn on").toBeGreaterThanOrEqual(lines);
}

// hera's Auto-approve in Settings: its box.
const box = (page: Page): Locator => page.getByTestId("auto-approve-toggle");

// The setting ticked in Settings, as hera then has it; and the stream again.
export async function tickAutoApprove(page: Page): Promise<void> {
  await openSettings(page);
  await live(page);
  await expect(box(page)).toBeEnabled();
  await expect(box(page), "the run's gateway has Auto-approve off between tests").not.toBeChecked();
  await box(page).click();
  await expect(box(page)).toBeChecked();
  await expect(box(page)).toBeEnabled();
  await toTheStream(page);
}

// The setting put back off, where it reads on, so that the next test finds it as this one did.
export async function leftOff(page: Page): Promise<void> {
  await openSettings(page);
  if (await box(page).count() === 0 || !(await box(page).isChecked()) || !(await box(page).isEnabled())) return;
  await box(page).click();
  await expect(box(page)).not.toBeChecked();
}
