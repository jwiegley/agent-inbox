// A question of which several options may be chosen (CC-179; J202, John's word of 2026-12-09: "a set of
// checkboxes where I check all of the items that I want ... and then a submit button that submits the items that
// I've checked"), in a browser.
//
// Every case rides on a stand-in (support/choice.ts): the fixture fleet has no session that asks such a
// question yet, so the open question of dev-approve is given hera's `select` of `many` and four options on its
// way to the page. The answer the page sends is held to its form here, `choices` and a null `choice`, and is
// answered in hera's place by her 202 of a held write, as the Undo of its hold is: the receipt of an answer
// delivered is the fleet's own session's to show, once it asks such a question.
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { expect, pairIn, test } from "./fixtures";
import { SEVERAL_ASK, SEVERAL_OPTIONS, severalAsked } from "./support/choice";
import { readEnv } from "./support/env";
import { endOwnCall, ownCall } from "./support/fleet";
import { uniqueName } from "./support/gateway";
import { HOLD_S, openStream, ROW_START, ROW_WAIT_MS, SETTLE_MS, waitedOut, watch } from "./support/page";
import type { Watched } from "./support/page";

// The session whose question stands in.
const OWN = "dev-approve";
// How long a case may take: hera's reading of the call, the page's waits, an answer's delivery, and the fleet's taking the session away.
const CHOICE_TEST_MS = 240_000;
// The row's mark of such a question, and the words of Submit (src/core/lines.ts).
const MARK = "choose several";

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

// The rows of dev-approve's questions.
function ownRows(page: Page): Locator {
  return page.locator('[data-testid="row"][data-item]').filter({ has: page.getByTestId("row-title").and(page.getByText(OWN, { exact: true })) });
}

// A device of the test's own, paired in `fresh`, at the stream, under a hold of HOLD_S, whose list holds no row of dev-approve's; and what its pages ask.
async function atTheStream(fresh: BrowserContext): Promise<{ page: Page; seen: Watched }> {
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("choice"));
  await openStream(page, HOLD_S);
  await expect(ownRows(page), "no question of dev-approve's stands from before").toHaveCount(0, { timeout: ROW_WAIT_MS });
  return { page, seen };
}

// The boxes of the item's bar, each by its key and whether it is checked, in order.
function boxes(page: Page): Promise<[string | null, boolean][]> {
  return page.locator('[data-testid="item"] [data-testid="check"]').evaluateAll((all) => all.map((one): [string | null, boolean] => [one.getAttribute("data-key"), one instanceof HTMLInputElement && one.checked]));
}

// The bodies of the answers that the page sent, as it sent them.
function answersSent(seen: Watched): unknown[] {
  return seen.bodies("POST", "/answer");
}

test("aChoiceOfSeveralIsCheckedBoxByBoxAndSubmitSendsWhatIsCheckedOnce", async ({ fresh }, info) => {
  test.setTimeout(CHOICE_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  await severalAsked(fresh, OWN);
  const { page, seen } = await atTheStream(fresh);
  try {
    ownCall();
    // Its row: the question and the mark that several may be chosen; no button that answers, its options in words.
    const row = ownRows(page);
    await expect(row, "hera reads the call, and its item is a row").toHaveCount(1, { timeout: ROW_WAIT_MS });
    const id = (await row.getAttribute("data-item")) ?? "";
    await expect(row.getByTestId("row-line")).toHaveText(SEVERAL_ASK);
    await expect(row.getByTestId("row-mark").filter({ hasText: new RegExp("^" + MARK + "$") })).toHaveCount(1);
    await expect(row.locator('[data-testid="row-action"][data-action^="answer:"]')).toHaveCount(0);

    // Its screen: a group named by the question, a box for each option with its label and its description, none checked; Submit off.
    await row.getByTestId("row-open").click({ position: ROW_START });
    const item = page.getByTestId("item"), group = item.getByTestId("bar-checks"), submit = item.getByTestId("bar-submit");
    await expect(item).toHaveAttribute("data-bar", "options");
    await expect(page.getByRole("group", { name: SEVERAL_ASK })).toHaveCount(1);
    expect(await boxes(page), "the boxes as the screen opens").toEqual(SEVERAL_OPTIONS.map(([key]) => [key, false]));
    for (const [key, label, description] of SEVERAL_OPTIONS) {
      const line = group.locator('[data-testid="check-row"][data-key="' + key + '"]');
      await expect(line.locator(".item-option-label")).toHaveText(label);
      await expect(line.locator(".item-option-detail")).toHaveText(description);
      await expect(page.getByRole("checkbox", { name: new RegExp(label) })).toHaveCount(1);
    }
    await expect(item.getByTestId("option")).toHaveCount(0);
    await expect(submit).toHaveText("Submit");
    await expect(submit).toBeDisabled();
    await waitedOut(page, SETTLE_MS);

    // A press on a line checks its box and sends nothing; Submit says how many are checked.
    await group.locator('[data-testid="check-row"][data-key="1"]').click();
    await group.locator('[data-testid="check-row"][data-key="3"] .item-option-label').click();
    expect(await boxes(page)).toEqual([["1", true], ["2", false], ["3", true], ["4", false]]);
    await expect(submit).toHaveText("Submit 2");
    await expect(submit).toHaveAccessibleName("Submit: 2 options chosen");
    await expect(submit).toBeEnabled();
    // An option's digit checks its box, and a second press of it clears it: no key answers.
    if (!phone) {
      await page.keyboard.press("2");
      expect(await boxes(page), "after the digit 2").toEqual([["1", true], ["2", true], ["3", true], ["4", false]]);
      await expect(submit).toHaveText("Submit 3");
      await page.keyboard.press("2");
      expect(await boxes(page), "after the digit 2 again").toEqual([["1", true], ["2", false], ["3", true], ["4", false]]);
      // Space on the box that has the focus checks it, and again clears it.
      await group.locator('[data-testid="check"][data-key="4"]').focus();
      await page.keyboard.press("Space");
      expect((await boxes(page))[3], "after Space on the fourth box").toEqual(["4", true]);
      await page.keyboard.press("Space");
      expect((await boxes(page))[3], "after Space again").toEqual(["4", false]);
    }
    await page.waitForTimeout(1_000);
    expect(answersSent(seen), "nothing is sent by a box").toEqual([]);

    // Submit: one answer, of the options checked, in the options' order, and of no one option.
    await submit.click();
    await expect(page.getByTestId("strip-line")).toHaveText(/^Answered Unit tests, Lint/);
    await expect.poll(() => answersSent(seen).length, "the page's answer").toBe(1);
    const body = answersSent(seen)[0];
    expect([Reflect.get(Object(body), "choices"), Reflect.get(Object(body), "choice"), Reflect.get(Object(body), "condition"), Reflect.get(Object(body), "path")], "the answer's choices, its choice, its condition and its path")
      .toEqual([["1", "3"], null, null, "screen"]);
    expect(answersSent(seen).length, "the answers sent in all").toBe(1);

    // His Undo, inside the hold: the hold is undone, the question is a row again, and its screen has his boxes as he had them.
    const undo = page.getByTestId("strip-undo");
    await expect(undo).toBeVisible();
    await undo.click();
    await expect.poll(() => seen.paths("DELETE").filter((path) => path.startsWith("/v1/holds/")).length, "the Undo of the hold").toBe(1);
    // Beside the list its row is back; and the screen shows the question again, by itself or from that row.
    if (!phone) await expect(row, "the row, the answer undone").toHaveCount(1, { timeout: ROW_WAIT_MS });
    await expect(async () => {
      if ((await item.getAttribute("data-item").catch(() => null)) !== id && await row.isVisible()) await row.getByTestId("row-open").click({ position: ROW_START });
      await expect(item).toHaveAttribute("data-item", id, { timeout: 2_000 });
    }, "the question's screen, the answer undone").toPass({ timeout: ROW_WAIT_MS });
    await expect(submit).toHaveText("Submit 2");
    expect(await boxes(page), "the boxes, the answer undone").toEqual([["1", true], ["2", false], ["3", true], ["4", false]]);
    await page.waitForTimeout((HOLD_S + 2) * 1_000);
    expect(answersSent(seen).length, "the answers sent, past the hold's end").toBe(1);
  } finally {
    endOwnCall();
  }
});
