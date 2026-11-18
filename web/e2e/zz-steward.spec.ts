// The steward's question from More to its applied answer (S6.4, S6.9; C3.3,
// C8.5, C11.2), against the fixture fleet: More, which answers nothing; the
// letter sheet, which sends nothing without a letter; Drop's confirmation,
// cancelled; and a letter with its condition, which hera takes, sends to the
// steward, and reads back as applied.
//
// The fleet asks its one steward question, dev-1, once, and an answer that
// takes effect closes it for the rest of the run. So this file is named to
// sort last, and its test runs in the last project alone: every other test
// of the steward's question undoes what it sent.
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { readEnv } from "./support/env";
import { paneText } from "./support/fleet";
import { member, openItem, openStream, watch, WRITE_WAIT_MS } from "./support/page";

// The steward's question, which the fleet asks once, and the condition John narrows its letter with.
const STEWARD_QUESTION = "stq:dev-steward:dev-1";
const CONDITION = "only on the fixture lock";
// How long the steward has to take what hera typed into its pane, and to answer it.
const STEWARD_WAIT_MS = 60_000;
// How long the test looks for a request that must not have gone.
const NOTHING_SENT_MS = 2_000;
// hera's receipts for a steward's answer (C11.2): typed to the steward, and applied by it.
const SENT = "Sent \u00B7 the steward applies it at its next turn", APPLIED = "\u2713 Applied";

// In the page: every line the strip reads from now on, in order. hera
// settles an answer it has sent at its next tick, which may follow the send
// at once, so the line of the receipt between is one that a poll may miss.
// The whole page is watched: the pass moves on once hera has taken the
// answer, and the strip is drawn anew where the next screen is a chat's.
async function recordStrip(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const seen: string[] = [];
    Reflect.set(window, "e2eStripLines", seen);
    const note = (): void => {
      const line = document.querySelector('[data-testid="strip-line"]')?.textContent ?? "";
      if (line !== "" && seen.at(-1) !== line) seen.push(line);
    };
    new MutationObserver(note).observe(document.body, { subtree: true, childList: true, characterData: true });
    note();
  });
  return () => page.evaluate(() => {
    const seen: unknown = Reflect.get(window, "e2eStripLines");
    return Array.isArray(seen) ? seen.map(String) : [];
  });
}

test.beforeEach(({}, info) => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
  test.skip(info.project.name !== "chromium-desktop", "the last project alone: the steward's question is asked once for each fleet");
});

test("theStewardsQuestionFromMoreToApplied", async ({ page, profile }) => {
  const seen = watch(profile.context);
  const write = (verb: string): string => "/v1/items/" + STEWARD_QUESTION + "/" + verb;
  await openStream(page);
  await openItem(page, "dev-steward");
  const item = page.getByTestId("item"), line = page.getByTestId("strip-line"), sheet = page.getByTestId("sheet");
  await expect(item).toHaveAttribute("data-item", STEWARD_QUESTION);

  // More answers nothing: hera holds it, then types it to the steward, and the question stays as it stands.
  await page.getByTestId("escape-more").click();
  await expect(line).toHaveText("More \u00B7 dev-1");
  await expect.poll(() => seen.responses("POST", write("more")).map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  await expect.poll(() => paneText("conductor-dev-steward"), { message: "the steward's pane holds the More", timeout: STEWARD_WAIT_MS }).toContain("dev-1 more");
  await expect(item).toHaveAttribute("data-item", STEWARD_QUESTION);

  // Reply opens the letter sheet, whose Send waits for a letter: its button takes no press, and its key sends nothing.
  await page.getByTestId("escape-reply").click();
  await expect(sheet).toHaveAttribute("data-sheet", "condition");
  await expect(page.getByTestId("sheet-send")).toBeDisabled();
  await page.getByTestId("sheet-text").fill(CONDITION);
  await page.getByTestId("sheet-text").press("Control+Enter");
  await page.waitForTimeout(NOTHING_SENT_MS);
  await expect(sheet).toHaveAttribute("data-sheet", "condition");
  expect(seen.bodies("POST", write("answer"))).toEqual([]);
  await page.getByTestId("sheet-cancel").click();
  await expect(sheet).toHaveCount(0);

  // Drop asks first, by the question's own id, and Cancel sends nothing.
  await page.getByTestId("item-menu").click();
  await page.getByTestId("menu-drop").click();
  await expect(page.getByTestId("drop-line")).toHaveText("Confirm: drop dev-1.");
  await page.getByTestId("drop-cancel").click();
  await expect(sheet).toHaveCount(0);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(seen.bodies("POST", write("drop"))).toEqual([]);
  expect(seen.bodies("POST", write("answer"))).toEqual([]);

  // The letter A with its condition: hera takes it, sends it to the steward, and the steward applies it.
  const lines = await recordStrip(page);
  await page.getByTestId("escape-reply").click();
  await page.getByTestId("sheet-letter").and(page.locator('[data-key="A"]')).click();
  await page.getByTestId("sheet-text").fill(CONDITION);
  await page.getByTestId("sheet-send").click();
  await expect.poll(() => seen.responses("POST", write("answer")).map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  expect(seen.bodies("POST", write("answer")).map((body) => [member(body, "choice"), member(body, "condition")])).toEqual([["A", CONDITION]]);
  await expect(sheet).toHaveCount(0);
  await expect.poll(async () => (await lines()).at(-1), { message: "the strip's last line", timeout: STEWARD_WAIT_MS }).toBe(APPLIED);
  const read = await lines();
  expect(read, "the strip read hera's receipt for the send before the one for its outcome").toContain(SENT);
  expect(read.indexOf(SENT)).toBeLessThan(read.indexOf(APPLIED));
  await expect(line).toHaveText(APPLIED);
});
