// A menu of seven answered from its sheet and by its key, against the
// fixture fleet, in both engines, each answer left to the gateway's verdict
// (the design, 6.4 and 7.6; C5.1). `dev-menu` asks it in place of its own
// menu (`menuOf`): a call of one question with seven options, of which the
// bar shows four and More options every one. The call of two questions that
// it can ask as well is answered whole, on its one page: form-whole.spec.ts.
//
// What the screen shows is held to the item as hera last served it whole to
// the page (`watch`): its question, and its options with their keys and
// their labels, in the producer's order. What an answer must carry is said
// by the client's own function on that served item (`digestOf` of
// support/digest.ts), and whether the page hashed what hera holds is said by
// hera alone; and the pane then says what it was given, in the fleet's own
// words.
//
// The test begins with dev-menu's own menu answered in its pane, since the
// fleet opens the seven only once the call before it is answered, and under
// no hold, so that an answer is typed as it is taken; and it brings dev-menu
// back to its own menu at its end (`settleMenu`), whatever stands in its
// pane, which the specs after this one expect. The hold is a setting that a
// profile keeps, and specs after this one answer on the worker's profile
// under the hold they find there: so the test pairs a device of its own
// (`fresh`, `pairIn`), which goes with the test, and sets no hold elsewhere.
import type { BrowserContext, Locator, Page } from "@playwright/test";
import type { Item, ItemOption } from "../src/core/wire/item";
import { expect, pairIn, test } from "./fixtures";
import { digestOf, itemOf } from "./support/digest";
import { readEnv } from "./support/env";
import { answerMenuInThePane, menuOf, paneHolds, settleMenu } from "./support/fleet";
import { uniqueName } from "./support/gateway";
import { answerPath, HAND_MS, itemWrites, member, open, openStream, option, question, ROW_WAIT_MS, watch, WRITE_WAIT_MS } from "./support/page";
import type { Watched } from "./support/page";

// The session that asks, by its title.
const MENU = "dev-menu";
// What the menu of seven asks, its rows as the pane draws them, and how many of them the bar shows.
const SEVEN_ASKS = "Which lane should the evaluation run first?";
const SEVEN_ROWS = ["Ingest (Recommended)", "Parse", "Index", "Rank", "Render", "Export", "Archive"] as const;
const SEVEN = SEVEN_ROWS.length;
const ON_THE_BAR = 4;
// What dev-menu's pane says once the seven has taken its sixth option, and its seventh.
const EXPORT_TAKEN = "Using Export for the evaluation.";
const ARCHIVE_TAKEN = "Using Archive for the evaluation.";
// The room of a test that has the fleet open the seven, twice with a keyboard, answers it and settles the pane again.
const SEVEN_TEST_MS = 240_000;
// How long nothing more is sent after an answer, before the test says that there was one.
const NOTHING_SENT_MS = 1_500;

// The item `id` as hera last served it whole to the page, with that answer: null until a read of it was answered.
function served(seen: Watched, id: string): { answer: unknown; item: Item } | null {
  const last = seen.responses("GET", "/v1/items/" + id).at(-1);
  return last === undefined || last.status !== 200 ? null : { answer: last.json, item: itemOf(last.json) };
}

// The same, awaited.
async function servedWhole(seen: Watched, id: string): Promise<{ answer: unknown; item: Item }> {
  await expect.poll(() => served(seen, id) !== null, { message: "hera served the item of " + id + " whole", timeout: ROW_WAIT_MS }).toBe(true);
  const whole = served(seen, id);
  if (whole === null) throw new Error("the item of " + id + " was read whole and is not held");
  return whole;
}

// The options of an item that is served with some.
function optionsOf(item: Item): ItemOption[] {
  if (item.options === null) throw new Error("hera served the item of " + item.id + " with no options");
  return item.options;
}

// Served options as a screen draws them: for each its key, its label and whether it is the recommended one, as `data-recommended` says it.
function asServed(options: readonly ItemOption[]): (string | null)[][] {
  return options.map((one) => [one.key, one.label, one.recommended ? "true" : "false"]);
}

// The options that `drawn` names, on the bar or in the sheet, in their order: for each its key, its label and what `data-recommended` says.
function asDrawn(drawn: Locator): Promise<(string | null)[][]> {
  return drawn.evaluateAll((all) => all.map((one) => [
    one.getAttribute("data-key"), one.querySelector(".item-option-label")?.textContent ?? null, one.getAttribute("data-recommended"),
  ]));
}

// What the page sent as its answers to the item `id`, in order, each as its choice, its path and its digest; and what hera said to each.
function sentTo(seen: Watched, id: string): { choice: unknown; path: unknown; digest: unknown }[] {
  return seen.bodies("POST", answerPath(id)).map((body) => ({ choice: member(body, "choice"), path: member(body, "path"), digest: member(body, "display_digest") }));
}
function saidTo(seen: Watched, id: string): number[] {
  return seen.responses("POST", answerPath(id)).map((answer) => answer.status);
}

// A device of the test's own, paired in `fresh`, at the stream, live, under no hold: its page.
async function ownPage(fresh: BrowserContext): Promise<Page> {
  const { page } = await pairIn(fresh, uniqueName("form"));
  await openStream(page, 0);
  return page;
}

// dev-menu's question once its row reads `ask`, opened from that row: the item's id.
async function openAsked(page: Page, ask: string): Promise<string> {
  const asked = question(page, MENU);
  await expect(asked.getByTestId("row-line"), "the row of what " + MENU + " asks now").toHaveText(ask, { timeout: ROW_WAIT_MS });
  return open(page, asked);
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

// The seven: the bar shows four, and More options the sheet of all seven in the
// producer's order; the sixth, which only the sheet lists, tapped there is one answer with the key hera served for
// it, and the pane says that it took Export. With a keyboard, on a second such menu, the key 7 answers the seventh,
// which the bar does not show: one answer, by the keyboard's path, and the pane says that it took Archive.
test("aMenuOfSevenShowsFourOnItsBarAndAnswersFromItsSheet", async ({ fresh, guard }, info) => {
  test.setTimeout(SEVEN_TEST_MS);
  // dev-menu's menu, where a test before left one open, is answered in its pane: the seven opens only then.
  await answerMenuInThePane();
  const seen = watch(fresh);
  try {
    menuOf("seven");
    const page = await ownPage(fresh);
    const shown = page.getByTestId("option"), sheet = page.getByTestId("sheet"), every = sheet.getByTestId("sheet-option");
    const id = await openAsked(page, SEVEN_ASKS);
    const { answer, item } = await servedWhole(seen, id), options = optionsOf(item), sixth = options[5];
    expect([item.ask, options.map((one) => one.label)], "what hera serves of the seven, its options as the pane draws them").toEqual([SEVEN_ASKS, SEVEN_ROWS]);
    if (sixth === undefined) throw new Error("hera served no sixth option");

    // The bar: four of the seven, the first four as served.
    await expect(page.getByTestId("panel-question")).toHaveText(SEVEN_ASKS);
    await expect(page.getByTestId("panel-step"), "a call of one question is no form").toHaveCount(0);
    await expect(shown).toHaveCount(ON_THE_BAR);
    expect(await asDrawn(shown), "the bar's four, as served").toEqual(asServed(options.slice(0, ON_THE_BAR)));

    // More options: the sheet of all seven, as served, in order. Opening it answers nothing.
    await expect(shown.first()).toBeEnabled();
    await page.getByTestId("more-options").click();
    await expect(sheet).toHaveAttribute("data-sheet", "more-options");
    await expect(every).toHaveCount(SEVEN);
    expect(await asDrawn(every), "the sheet's seven, as served").toEqual(asServed(options));
    expect(await asDrawn(shown), "the sixth option stands in the sheet alone").not.toContainEqual(asServed([sixth])[0]);
    expect(sentTo(seen, id), "opening the sheet answered nothing").toEqual([]);

    // The sixth, tapped in the sheet: the sheet closes, and it is one answer with the sixth served key, which hera takes.
    await every.nth(5).click();
    await expect(sheet).toHaveCount(0);
    await expect.poll(() => saidTo(seen, id), { message: "hera's word on the answer from the sheet", timeout: WRITE_WAIT_MS }).toEqual([202]);
    expect(sentTo(seen, id)).toEqual([{ choice: sixth.key, path: "screen", digest: await digestOf(answer) }]);
    await paneHolds(MENU, EXPORT_TAKEN);

    // With a keyboard, on a second such menu: 7 answers the seventh option, which only the sheet lists, and the sheet is never opened.
    if (!info.project.name.endsWith("-phone")) {
      menuOf("seven");
      await openStream(page);
      await expect.poll(async () => (await question(page, MENU).count()) === 0 ? id : question(page, MENU).getAttribute("data-item"),
        { message: "the row of the second menu of seven, an item of its own", timeout: ROW_WAIT_MS }).not.toBe(id);
      const second = await openAsked(page, SEVEN_ASKS);
      const again = await servedWhole(seen, second), seventh = optionsOf(again.item)[6];
      if (seventh === undefined) throw new Error("hera served no seventh option");
      await expect(shown).toHaveCount(ON_THE_BAR);
      expect(await asDrawn(shown), "the seventh option is not on the bar").not.toContainEqual(asServed([seventh])[0]);
      await expect(shown.first()).toBeEnabled();
      await page.waitForTimeout(HAND_MS);
      await page.keyboard.press("7");
      await expect.poll(() => saidTo(seen, second), { message: "hera's word on the answer by the key", timeout: WRITE_WAIT_MS }).toEqual([202]);
      expect(sentTo(seen, second)).toEqual([{ choice: seventh.key, path: "keyboard", digest: await digestOf(again.answer) }]);
      await paneHolds(MENU, ARCHIVE_TAKEN);
      await page.waitForTimeout(NOTHING_SENT_MS);
      expect(itemWrites(seen).filter((path) => path.startsWith("/v1/items/" + second + "/")), "one key, one write").toEqual([answerPath(second)]);
    }
    expect(guard.violations).toEqual([]);
  } finally {
    settleMenu();
  }
});
