// A form answered whole, in a browser (C8.30; J221; CC-189): the fleet's own
// form, which hera serves with every question on its item, and the page's
// clock for "at once".
//
// The form is dev-approve's (`dev-fleet own-call --choice-form`): a session's
// own call of two questions, the first of which takes several of its three
// options and the second one of two. hera reads the call from the session's
// record and serves it as one item that says both questions; the page's
// screen asks them itself, and his answer to the last sends both answers in
// one write (J255: there is no page's review), which hera then enters in the
// pane's own dialog, a question after the other, and submits its review.
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { expect, pairIn } from "../fixtures";
import { uniqueName } from "./gateway";
import { HOLD_S, openStream, ROW_WAIT_MS, watch } from "./page";
import type { Watched } from "./page";

// The fleet's session that asks.
export const OWN = "dev-approve";
// Its form's two questions, and their options by key and label (the gateway's `devfleet.fleet`).
export const NOTES_ASK = "Which of the fixture notes shall the index keep, of the three that the last run left in the scratch store?";
export const NOTES: readonly (readonly [key: string, label: string])[] = [["1", "Alpha notes"], ["2", "Beta ledger"], ["3", "Gamma index"]];
export const BANNER_ASK = "And which banner shall the index page take, of the two that the fixture theme has?";
export const BANNERS: readonly (readonly [key: string, label: string])[] = [["1", "Plain"], ["2", "Striped"]];
// How long the next question may take to stand on screen after a press (J221: "you tap through them with no wait"): nothing is asked of hera, so it is the time of a drawing.
export const NEXT_QUESTION_MS = 300;
// How long hera may take beyond a receipt's own wait to enter the answers in the pane's dialog and see the call answered.
export const ENTERED_MS = 40_000;

// The rows of dev-approve's questions.
export function ownRows(page: Page): Locator {
  return page.locator('[data-testid="row"][data-item]').filter({ has: page.getByTestId("row-title").and(page.getByText(OWN, { exact: true })) });
}

// A device of the test's own, paired in `fresh`, at the stream, under a hold of HOLD_S, whose list holds no row of dev-approve's; and what its pages ask.
export async function atTheStream(fresh: BrowserContext, name: string): Promise<{ page: Page; seen: Watched }> {
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName(name));
  await openStream(page, HOLD_S);
  await expect(ownRows(page), "no question of dev-approve's stands from before").toHaveCount(0, { timeout: ROW_WAIT_MS });
  return { page, seen };
}

// The bodies of the answers that the page sent, as it sent them, and the statuses of hera's answers to them.
export function answersSent(seen: Watched): unknown[] {
  return seen.bodies("POST", "/answer");
}
export function answersTaken(seen: Watched): number[] {
  return seen.responses("POST", "/answer").map((answer) => answer.status);
}

// The boxes of the item's bar, each by its key and whether it is checked, in order.
export function boxes(page: Page): Promise<[string | null, boolean][]> {
  return page.locator('[data-testid="item"] [data-testid="check"]').evaluateAll((all) => all.map((one): [string | null, boolean] => [one.getAttribute("data-key"), one instanceof HTMLInputElement && one.checked]));
}

// The list of what the form holds answered of its other questions, under the question on screen (J255; FormReview.tsx, the review's list
// until then), as the screen draws it: for each question its line, what is said of its answer, and whether that answer is a button of his.
export function answersListed(page: Page): Promise<[string | null, string | null, boolean][]> {
  return page.locator('[data-testid="form-review"] [data-testid="review-row"]').evaluateAll((all) => all.map((row): [string | null, string | null, boolean] => {
    const his = row.querySelector('[data-testid="review-answer"]'), kept = row.querySelector('[data-testid="review-kept"]');
    return [row.querySelector('[data-testid="review-ask"]')?.textContent ?? null, (his ?? kept)?.textContent ?? null, his !== null];
  }));
}

// The name, on the page's window, of what `timeTheQuestion` keeps there.
const QUESTION_MARK = "inboxE2eQuestion";

// The time the item's screen takes to show another question at a press on a control that answers the one on screen,
// measured in the page by its own clock (`performance.now`): from the click as the document first hears it, before
// any handler of the page's, to the change of the words of `[data-testid="panel-question"]`, as a MutationObserver
// hears it, which is before the browser paints it. An `expect` that polls for seconds says nothing of "at once";
// this does. The controls are an option's button, the boxes' Next, and an answer listed under the question. It is armed
// before the press, and the function given back reads the time once the question has changed: null while no such
// control was pressed or the question's words stand as they stood.
export async function timeTheQuestion(page: Page): Promise<() => Promise<number | null>> {
  await page.evaluate((name) => {
    const asked = (): string | null => document.querySelector('[data-testid="panel-question"]')?.textContent ?? null;
    const marks: { pressed: number | null; came: number | null; was: string | null } = { pressed: null, came: null, was: asked() };
    Reflect.set(window, name, marks);
    const pressed = (event: Event): void => {
      if (marks.pressed !== null || !(event.target instanceof Element)) return;
      if (event.target.closest('[data-testid="option"], [data-testid="bar-submit"], [data-testid="review-answer"]') === null) return;
      marks.was = asked();
      marks.pressed = performance.now();
    };
    document.addEventListener("click", pressed, { capture: true });
    const seen = new MutationObserver(() => {
      const now = asked();
      if (marks.pressed === null || marks.came !== null || now === null || now === marks.was) return;
      marks.came = performance.now();
      seen.disconnect();
      document.removeEventListener("click", pressed, { capture: true });
    });
    seen.observe(document.body, { subtree: true, childList: true, characterData: true });
  }, QUESTION_MARK);
  return () => page.evaluate((name): number | null => {
    const marks: unknown = Reflect.get(window, name);
    const pressed: unknown = typeof marks === "object" && marks !== null ? Reflect.get(marks, "pressed") : null;
    const came: unknown = typeof marks === "object" && marks !== null ? Reflect.get(marks, "came") : null;
    return typeof pressed === "number" && typeof came === "number" ? came - pressed : null;
  }, QUESTION_MARK);
}

// Holds back hera's answer to the read of one item whole until `release`, as a slow network does, and notes from then on each bar that the item's
// screen says (its `data-bar`), in order: what he sees of an item that he opens from its row before it is read whole.
export async function holdTheRead(page: Page): Promise<{ release: () => void; bars: () => Promise<string[]> }> {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/v1/items/page*", async (route) => {
    if (route.request().method() === "GET") await held;
    await route.continue();
  });
  await page.evaluate(() => {
    const bars: string[] = [];
    Reflect.set(window, "inboxE2eBars", bars);
    new MutationObserver(() => {
      const bar = document.querySelector('[data-testid="item"]')?.getAttribute("data-bar");
      if (bar != null && bars.at(-1) !== bar) bars.push(bar);
    }).observe(document.body, { subtree: true, childList: true, attributes: true });
  });
  return { release, bars: () => page.evaluate(() => Reflect.get(window, "inboxE2eBars") as string[]) };
}
