// A form answered step by step and a menu of seven answered from its sheet
// and by its key, against the fixture fleet, in both engines, each answer
// left to the gateway's verdict (the design, 6.11, 6.4 and 7.6; C1.2's Form;
// C5.1). `dev-menu` asks either in place of its own menu (`menuOf`): a call
// of two questions drawn as Claude's form, a tab for each and then its
// review, which hera serves as one item at the step of its newest row; and a
// call of one question with seven options, of which the bar shows four and
// More options every one.
//
// What a step shows is held to the item as hera last served it whole to the
// page (`watch`): its question, its step of its steps, and its options with
// their keys, their labels and the recommended one, in the producer's order.
// What an answer must carry is said by the client's own function on that
// served item (`digestOf` of support/digest.ts), and whether the page hashed
// what hera holds is said by hera alone: a 202 for each step of the form,
// whose digests differ since each covers its step's question, its options
// and its place in the call; and the pane then says what it was given, in
// the fleet's own words.
//
// Each test begins with dev-menu's own menu answered in its pane, since the
// fleet opens a form only once the call before it is answered, and under no
// hold, so that an answer is typed as it is taken; and each brings dev-menu
// back to its own menu at its end (`settleMenu`), whatever stands in its
// pane, which the specs after this one expect. The hold is a setting that a
// profile keeps, and specs after this one answer on the worker's profile
// under the hold they find there: so each test pairs a device of its own
// (`fresh`, `pairIn`), which goes with the test, and sets no hold elsewhere.
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { formStep } from "../src/core/lines";
import type { Item, ItemOption } from "../src/core/wire/item";
import { expect, pairIn, test } from "./fixtures";
import { digestOf, HEX64, itemOf } from "./support/digest";
import { readEnv } from "./support/env";
import { answerMenuInThePane, menuOf, paneHolds, scan, settleMenu } from "./support/fleet";
import { uniqueName } from "./support/gateway";
import { HAND_MS, itemWrites, member, open, openStream, option, question, ROW_WAIT_MS, watch, WRITE_WAIT_MS } from "./support/page";
import type { Watched } from "./support/page";

// The session that asks, by its title.
const MENU = "dev-menu";
// What the form asks at each of its three steps, the review's question last, and how many steps it has.
const FORM_ASKS = ["Which lanes should the evaluation cover?", "Which records should the evaluation keep?", "Ready to submit your answers?"] as const;
const FORM_STEPS = FORM_ASKS.length;
// The rows of each step as dev-menu's pane draws them, in order: a tab's options, where Claude writes its mark after the label of the
// recommended one, and the review's two.
const FORM_ROWS = [["All lanes (Recommended)", "Changed lanes only"], ["Every record (Recommended)", "Failures only", "No records"], ["Submit answers", "Cancel"]] as const;
// What dev-menu's pane says once the form's review was submitted with the first option of each tab.
const FORM_TAKEN = "Using All lanes (Recommended) and Every record (Recommended) for the evaluation.";
// What the menu of seven asks, its rows as the pane draws them, and how many of them the bar shows.
const SEVEN_ASKS = "Which lane should the evaluation run first?";
const SEVEN_ROWS = ["Ingest (Recommended)", "Parse", "Index", "Rank", "Render", "Export", "Archive"] as const;
const SEVEN = SEVEN_ROWS.length;
const ON_THE_BAR = 4;
// Claude's mark of the recommended option, which the pane draws after its label; hera serves the label without it and says `recommended` of the option.
const MARK = " (Recommended)";
// What dev-menu's pane says once the seven has taken its sixth option, and its seventh.
const EXPORT_TAKEN = "Using Export for the evaluation.";
const ARCHIVE_TAKEN = "Using Archive for the evaluation.";
// The room of a test that has the fleet open a form, answers it step by step and settles the pane again.
const FORMS_TEST_MS = 240_000;
// How long nothing more is sent after an answer, before the test says that there was one.
const NOTHING_SENT_MS = 1_500;

// The path of the answer call of the item `id`.
function answerPath(id: string): string {
  return "/v1/items/" + id + "/answer";
}

// The item `id` as hera last served it whole to the page, with that answer: null until a read of it was answered.
function served(seen: Watched, id: string): { answer: unknown; item: Item } | null {
  const last = seen.responses("GET", "/v1/items/" + id).at(-1);
  return last === undefined || last.status !== 200 ? null : { answer: last.json, item: itemOf(last.json) };
}

// The same, awaited until the item so served is at the step `step` of a form, 0 standing for an item that has no form.
async function servedAt(seen: Watched, id: string, step: number): Promise<{ answer: unknown; item: Item }> {
  await expect.poll(() => {
    const whole = served(seen, id);
    return whole === null ? "not read" : whole.item.form?.step ?? 0;
  }, { message: "the step of the item of " + id + " as hera last served it whole", timeout: ROW_WAIT_MS }).toBe(step);
  const whole = served(seen, id);
  if (whole === null) throw new Error("the item of " + id + " was read whole and is not held");
  return whole;
}

// The options of an item that is served with some.
function optionsOf(item: Item): ItemOption[] {
  if (item.options === null) throw new Error("hera served the item of " + item.id + " with no options");
  return item.options;
}

// Served options as the session's pane draws their rows: each label, with Claude's mark after the recommended one.
function asInThePane(options: readonly ItemOption[]): string[] {
  return options.map((one) => (one.label ?? "") + (one.recommended ? MARK : ""));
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

// The form, walked: at each of its three steps the screen shows the step as hera served it, and a tap on its first
// option is one answer that hera takes, with the digest of that step. After a question's tap the screen stays on the
// question he answered, under his answer's line in the answers' place, and his Next, in the foot band, shows the
// next step with live options (the ruling on the pass of 2026-12-01). The review's first option submits and stays
// as any answer does, until his Next; the pane says what the two tabs took, and the form's row in the stream said
// which step it asked.
test("aFormIsAnsweredStepByStepAndItsReviewSubmits", async ({ fresh, guard }) => {
  test.setTimeout(FORMS_TEST_MS);
  // dev-menu's menu, where a test before left one open, is answered in its pane: the form opens only then.
  await answerMenuInThePane();
  const seen = watch(fresh);
  try {
    menuOf("form");
    const page = await ownPage(fresh);
    // The form's row says which of its steps it asks, before any other mark.
    const asked = question(page, MENU);
    await expect(asked.getByTestId("row-line")).toHaveText(FORM_ASKS[0], { timeout: ROW_WAIT_MS });
    await expect(asked.getByTestId("row-mark").first()).toHaveText(formStep(1, FORM_STEPS, false));
    const id = await openAsked(page, FORM_ASKS[0]);
    const digests: unknown[] = [];
    for (let step = 1; step <= FORM_STEPS; step += 1) {
      const ask = FORM_ASKS[step - 1] ?? "";
      if (step > 1) {
        // The same item, on the same screen, back in its run at this step: the screen still shows the question he
        // answered, under hera's line of his answer in the answers' place, with no option to press and under no
        // `Changed, show new version`. Nothing came under his finger by itself.
        await expect(page.getByTestId("item"), "the screen is still the form's").toHaveAttribute("data-item", id);
        await servedAt(seen, id, step);
        await expect(page.getByTestId("bar-line"), "hera's line of the answer to step " + String(step - 1)).toHaveText(/Recorded|Chosen/, { timeout: ROW_WAIT_MS });
        await expect(page.getByTestId("panel-question"), "the question he answered stays").toHaveText(FORM_ASKS[step - 2] ?? "");
        await expect(page.getByTestId("item")).toHaveAttribute("data-bar", "settled");
        await expect(page.getByTestId("option").first(), "no option is shown").toBeHidden();
        await expect(page.getByTestId("bar-changed")).toHaveCount(0);
        // His Next, in the foot band, shows the step: its question with its options.
        await page.getByTestId("band-next").click();
        await expect(page.getByTestId("panel-question"), "the form's step " + String(step) + ", at his Next").toHaveText(ask, { timeout: ROW_WAIT_MS });
        await expect(page.getByTestId("item")).toHaveAttribute("data-bar", "options");
      }
      const { answer, item } = await servedAt(seen, id, step), options = optionsOf(item), first = options[0];
      if (first === undefined) throw new Error("hera served step " + String(step) + " of the form with no option");
      expect([item.ask, item.form], "what hera serves at step " + String(step)).toEqual([ask, { step, steps: FORM_STEPS, review: step === FORM_STEPS }]);
      expect(asInThePane(options), "the options hera serves at step " + String(step) + ", as the pane draws them").toEqual(FORM_ROWS[step - 1]);

      // The screen shows the step as served: its question, its place in the form, and its options in their order.
      await expect(page.getByTestId("panel-question")).toHaveText(ask);
      await expect(page.getByTestId("panel-step")).toHaveText(formStep(step, FORM_STEPS, step === FORM_STEPS));
      await expect(page.getByTestId("option")).toHaveCount(options.length);
      expect(await asDrawn(page.getByTestId("option")), "the options of step " + String(step) + ", as served").toEqual(asServed(options));

      // Its first option, tapped once it takes a press: one answer more, which hera takes, with the served key and the client's digest of the served item.
      await expect(option(page, first.key)).toBeEnabled();
      await option(page, first.key).click();
      await expect.poll(() => saidTo(seen, id), { message: "hera's word on each step's answer so far", timeout: WRITE_WAIT_MS }).toEqual(Array.from({ length: step }, () => 202));
      const sent = sentTo(seen, id)[step - 1];
      expect(sent?.digest, "the digest of the answer to step " + String(step)).toEqual(expect.stringMatching(HEX64));
      expect(sent, "the answer to step " + String(step)).toEqual({ choice: first.key, path: "screen", digest: await digestOf(answer) });
      digests.push(sent?.digest);
      // The review's tap stays on the item, as any answer does; his Next goes on, or ends the pass.
      if (step === FORM_STEPS) {
        await expect(page.getByTestId("item"), "the screen stays on the form's review").toHaveAttribute("data-item", id);
        await page.getByTestId("band-next").click();
        await expect(page.locator('[data-testid="item"][data-item="' + id + '"]'), "the screen went on from the form at his Next").toHaveCount(0);
      }

      // The pane has taken it: it stands at the next tab, at the review, or at what Claude says of the answers; and the pass that pages it.
      await paneHolds(MENU, FORM_ASKS[step] ?? FORM_TAKEN);
      scan();
    }
    expect(sentTo(seen, id), "one answer for each step, and no more").toHaveLength(FORM_STEPS);
    expect(new Set(digests).size, "each step was answered under a digest of its own").toBe(FORM_STEPS);
    // The development assertion held for every step shown: no served digest differed from the page's own (C5.1).
    expect(guard.violations).toEqual([]);
  } finally {
    settleMenu();
  }
});

// The seven: the bar shows four, the recommended first among them, and More options the sheet of all seven in the
// producer's order; the sixth, which only the sheet lists, tapped there is one answer with the key hera served for
// it, and the pane says that it took Export. With a keyboard, on a second such menu, the key 7 answers the seventh,
// which the bar does not show: one answer, by the keyboard's path, and the pane says that it took Archive.
test("aMenuOfSevenShowsFourOnItsBarAndAnswersFromItsSheet", async ({ fresh, guard }, info) => {
  test.setTimeout(FORMS_TEST_MS);
  // dev-menu's menu, where a test before left one open, is answered in its pane: the seven opens only then.
  await answerMenuInThePane();
  const seen = watch(fresh);
  try {
    menuOf("seven");
    const page = await ownPage(fresh);
    const shown = page.getByTestId("option"), sheet = page.getByTestId("sheet"), every = sheet.getByTestId("sheet-option");
    const id = await openAsked(page, SEVEN_ASKS);
    const { answer, item } = await servedAt(seen, id, 0), options = optionsOf(item), sixth = options[5];
    expect([item.ask, asInThePane(options)], "what hera serves of the seven, its options as the pane draws them").toEqual([SEVEN_ASKS, SEVEN_ROWS]);
    if (sixth === undefined) throw new Error("hera served no sixth option");

    // The bar: four of the seven, the first four as served, and the first of them the recommended one.
    await expect(page.getByTestId("panel-question")).toHaveText(SEVEN_ASKS);
    await expect(page.getByTestId("panel-step"), "a call of one question is no form").toHaveCount(0);
    await expect(shown).toHaveCount(ON_THE_BAR);
    expect(await asDrawn(shown), "the bar's four, as served").toEqual(asServed(options.slice(0, ON_THE_BAR)));
    await expect(shown.first()).toHaveAttribute("data-recommended", "true");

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
      const again = await servedAt(seen, second, 0), seventh = optionsOf(again.item)[6];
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
