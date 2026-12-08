// A session's question that takes only a typed answer is a row of the Inbox
// (J189, John's word of 2026-12-08, of two sessions that stood asking him
// for words of his own while the Inbox showed neither: "I'd like to see
// those too, even though they are not poll questions, since they are
// questions that must be answered in order to progress the goal."), in a
// browser, against the fixture fleet.
//
// hera marks such a question as one for its terminal by one fixed line (the
// gateway's `vocab.TYPED_ANSWER`), and the Inbox lists the item so marked
// and no other that needs its terminal (src/core/stream/model.ts). The
// fixture fleet has no session that asks so, so dev-menu's open question is
// given that shape on its way to the page (support/typedRow.ts): no option,
// the mark for hera's line, neither a Reply nor a Chat. The item is hera's
// own all the same, so its writes are ones hera takes, its terminal's view
// is dev-menu's pane, and an answer made in that pane takes it out of the
// stream by hera's own word.
//
// Each case stands on a device of its own. A Mark read is undone inside its
// hold, so that the fleet's question stands for the specs that follow; the
// last case answers the menu in its pane, as the specs that need it away do.
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { ownDevice } from "./support/chat";
import { answerMenuInThePane, MENU_OPEN, openForm } from "./support/fleet";
import { answersOf, HOLD_S, LIST_SETTLE_MS, middleOf, question, ROW_START, ROW_WAIT_MS, rowButton, rowOf, sectionOf, waitedOut, WRITE_WAIT_MS } from "./support/page";
import type { Watched as Calls } from "./support/page";
import { readEnv } from "./support/env";
import { movedOver, watchPoint, watchRows } from "./support/still";
import { typedAnswers } from "./support/typedRow";

// The session whose question stands in, and hera's line for a question that takes only a typed answer (the gateway's `vocab.TYPED_ANSWER`).
const MENU = "dev-menu", TYPED = "A typed answer: answer at the terminal";
// The row's mark for an item that is answered at its terminal, and the heading of such an item's bar (src/core/lines.ts).
const MARK = "answer at the terminal", HEADING = "Answer at the terminal";
// How long a case may take: the fleet's passes, a hold and its end.
const TYPED_TEST_MS = 300_000;
// How long hera may take to say twice what the fleet just did, and how long a list is read after what was awaited has come.
const SECOND_WORD_MS = 12_000, AFTER_MS = 3_000;

// A device of the case's own on which dev-menu's open question is a typed-answer question, at the list, under a hold of HOLD_S.
async function typedDevice(fresh: Parameters<typeof ownDevice>[0]): Promise<{ page: Page; seen: Calls }> {
  await typedAnswers(fresh, MENU, TYPED);
  return ownDevice(fresh, HOLD_S);
}

// Every control of `root`: what it is, what it says it does, and whether it is disabled or says so.
function controlsOf(root: Locator): Promise<[string | null, string | null, boolean][]> {
  return root.locator("button, a, input, textarea, select").evaluateAll((all) => all.map((one): [string | null, string | null, boolean] =>
    [one.getAttribute("data-testid"), one.getAttribute("data-action"), (one as HTMLButtonElement).disabled === true || one.getAttribute("aria-disabled") === "true"]));
}

// The statuses of hera's answers to the device's Mark reads.
function reads(seen: Calls): number[] {
  return seen.responses("POST", "/read").map((answer) => answer.status);
}

// The row's mark that its item is answered at its terminal, among whatever other marks the row bears, as that hera read it again.
function markOf(row: Locator): Locator {
  return row.getByTestId("row-mark").filter({ hasText: new RegExp("^" + MARK + "$") });
}

// Whether a change of what stands under the mouse is only the row's age read anew, `4m` become `5m`: the clock's
// own tick in a row that stood, at a minute's end, which is no move of the list's and comes whatever the list does.
function onlyItsAge(change: string): boolean {
  const sides = /^\d+ ms: \[(.*)\] -> \[(.*)\]$/s.exec(change);
  const ageless = (side: string): string => side.replace(/(\u00B7 hera)(?:now|\d+[mhd])/, "$1");
  return sides !== null && sides[1] !== sides[2] && ageless(sides[1] ?? "") === ageless(sides[2] ?? "");
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

// The row, as the list is opened: among the questions, counted in their
// head and in the Inbox's, with its kind, its session, its question and the
// mark that it is answered at its terminal; no option's button and no option
// listed, since it has none. What it offers is what he can use (J123, J141):
// its own control, which opens it, Open and Mark read at its end, and its
// menu, whose entries are those two, the terminal's view, Not a question
// and Copy id; none is disabled once the list has settled, and there is no
// answer, no Chat and no More options. Mark read is a write hera takes: the
// row goes at his press, hera holds the mark, and his Undo brings the row
// back, hera having marked nothing.
test("aTypedAnswerQuestionIsARowWithItsMarkAndEveryControlOfItIsOneHeCanUse", async ({ fresh }, info) => {
  test.setTimeout(TYPED_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  openForm(MENU);
  const { page, seen } = await typedDevice(fresh);
  const row = question(page, MENU);
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await row.getAttribute("data-item")) ?? "";
  await expect(row).toHaveAttribute("data-kind", "poll");
  await expect(row.getByTestId("row-kind")).toHaveText("POLL");
  await expect(row.getByTestId("row-title")).toHaveText(MENU);
  await expect(row.getByTestId("row-line")).toHaveText(/\?$/);
  await expect(markOf(row)).toHaveCount(1);
  await expect(row.locator('[data-testid="row-options"], [data-testid="row-listed"]')).toHaveCount(0);
  await expect(answersOf(row)).toHaveCount(0);
  expect(await sectionOf(row), "the section the row stands in").toBe("questions");
  // The numbers count it: the Inbox's the rows it lists, and the questions' head its own.
  const listed = await page.locator('[data-testid="stream"] [data-testid="row"][data-item]').count();
  await expect(page.getByTestId("stream-title")).toHaveText("Inbox " + String(listed));
  await expect(page.getByTestId("section-questions")).toContainText(String(await page.locator('[data-testid="row"][data-item]:is([data-kind="poll"], [data-kind="yesno"])').count()));

  // What the row offers, the list settled: nothing of it is disabled.
  await waitedOut(page, LIST_SETTLE_MS);
  await expect(row.locator('button[data-settling="true"]')).toHaveCount(0);
  expect(await controlsOf(row), "the row's controls").toEqual([["row-open", null, false], ["row-action", "open", false], ["row-action", "read", false], ["row-more", null, false]]);
  // Its menu, by the button at the row's end under a mouse, and by the menu's own gesture on a phone.
  if (phone) await row.dispatchEvent("contextmenu");
  else {
    await row.hover();
    await row.getByTestId("row-more").click();
  }
  const menu = page.getByTestId("row-menu");
  await expect(menu).toBeVisible();
  expect((await controlsOf(menu)).map(([, action, off]) => [action, off]), "the menu's entries").toEqual([["open", false], ["read", false], ["pane", false], ["noise", false], ["copy", false]]);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);

  // Mark read, by the row's own button under a mouse and by its menu on a phone: hera takes the write and holds it; the row goes at his press.
  if (phone) {
    await row.dispatchEvent("contextmenu");
    await menu.locator('[data-testid="menu-item"][data-action="read"]').click();
  } else {
    await row.hover();
    await rowButton(row, "read").click();
  }
  await expect(rowOf(page, id), "the row, his Mark read made").toHaveCount(0, { timeout: WRITE_WAIT_MS });
  await expect.poll(() => reads(seen), "hera's answer to the Mark read").toEqual([202]);
  expect(seen.paths("POST").filter((path) => path.endsWith("/read")).map((path) => decodeURIComponent(path)), "the item marked").toEqual(["/v1/items/" + id + "/read"]);
  // His Undo, inside the hold: the row is back, and stands past the hold's end, hera having marked nothing.
  const undo = page.getByTestId("strip-undo");
  await expect(undo).toBeVisible();
  await undo.click();
  await expect(rowOf(page, id), "the row, the Mark read undone").toBeVisible({ timeout: WRITE_WAIT_MS });
  await page.waitForTimeout((HOLD_S + 2) * 1_000);
  await expect(rowOf(page, id), "the row, past the hold's end").toBeVisible();
  await expect(markOf(rowOf(page, id))).toHaveCount(1);
});

// The item's own screen, from its row: the question as its heading; the bar
// that says where it is answered, with hera's line as its reason; the
// terminal's view and Not a question, each one he can press; no option, no
// Reply and no Chat; and no control of its own disabled. The context is
// hera's, the fixture menu's own here, shut under its label until pressed.
// The terminal's view is the session's own pane, in which the menu stands;
// its way back is the item's screen again; and the step back from the item
// is the list, with the row where it stood, read now.
test("itsScreenSaysWhereItIsAnsweredAndTheTerminalsViewAndTheWayBackTakeHisPress", async ({ fresh }, info) => {
  test.setTimeout(TYPED_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  openForm(MENU);
  const { page, seen } = await typedDevice(fresh);
  const row = question(page, MENU);
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await row.getAttribute("data-item")) ?? "", ask = (await row.getByTestId("row-line").textContent()) ?? "";
  const session = (await row.getByTestId("row-title").textContent()) ?? "";
  await row.getByTestId("row-open").click({ position: ROW_START });
  const item = page.getByTestId("item");
  await expect(item).toHaveAttribute("data-item", id, { timeout: ROW_WAIT_MS });
  await expect(item).toHaveAttribute("data-bar", "needsPane");
  await expect(item.getByTestId("panel-question")).toHaveText([ask]);
  await expect(item.getByTestId("item-asker")).toHaveText(session);
  // The bar: the heading, hera's line, and the two ways on.
  const bar = item.getByTestId("bar");
  await expect(bar).toContainText(HEADING);
  await expect(item.getByTestId("bar-reason")).toHaveText(TYPED);
  await expect(item.getByTestId("bar-pane")).toHaveText("Terminal view");
  await expect(item.getByTestId("bar-noise")).toHaveText("Not a question");
  await expect(item.locator('[data-testid="option"], [data-testid="item-options"], [data-testid="escape-reply"], [data-testid="escape-chat"], [data-testid="composer"], textarea')).toHaveCount(0);
  // The screen settled: none of its controls waits, and none is disabled, but the pass's two at the walk's ends: Previous item on the list's first
  // item and Next item on its last stand disabled on every item's screen, which is no rule of this item's and is left as it is here.
  await waitedOut(page, LIST_SETTLE_MS);
  await expect(item.locator('button[data-settling="true"]')).toHaveCount(0);
  expect((await controlsOf(item)).filter(([name, , off]) => off && name !== "item-prev" && name !== "item-next"), "the controls of the item's screen that are disabled").toEqual([]);
  // Its menu offers no chat with the session, which stands in this question and takes no message; what it offers can be pressed.
  await item.getByTestId("item-menu").click();
  await expect(page.getByTestId("menu-copy")).toBeVisible();
  expect(await page.locator('[data-testid^="menu-"]').evaluateAll((all) => all.map((one) => [one.getAttribute("data-testid"), (one as HTMLButtonElement).disabled])), "the menu's entries")
    .toEqual([["menu-read", false], ["menu-noise", false], ["menu-copy", false]]);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("menu-copy")).toHaveCount(0);
  // The context is under its label, shut, and opens in place.
  const label = item.getByTestId("item-capture-toggle");
  await expect(label).toHaveAttribute("aria-expanded", "false");
  await label.click();
  await expect(label).toHaveAttribute("aria-expanded", "true");
  await expect(item.getByTestId("item-context")).toHaveText(/\S/);

  // The terminal's view: dev-menu's pane, with its menu; and its way back is the item's screen.
  await item.getByTestId("bar-pane").click();
  const pane = page.getByTestId("pane");
  await expect(pane).toBeVisible();
  await expect(pane.getByTestId("pane-session")).toHaveText(MENU);
  await expect(pane.getByTestId("pane-text")).toContainText(MENU_OPEN, { timeout: ROW_WAIT_MS });
  await pane.getByTestId("pane-back").click();
  await expect(pane).toHaveCount(0);
  await expect(item).toHaveAttribute("data-item", id);
  await expect(item.getByTestId("bar-reason")).toHaveText(TYPED);

  // The step back: the list, and the item's row in it, read now and marked as before. Beside the list the row stood all the while.
  await item.getByTestId("item-back").click();
  if (phone) await expect(item).toHaveCount(0);
  const back = rowOf(page, id);
  await expect(back).toBeVisible();
  await expect(markOf(back)).toHaveCount(1);
  await expect(back).not.toHaveAttribute("data-unopened", "true");
  // Nothing was written to the item: the screen's two ways on were looked at, and one of them pressed, which writes nothing.
  expect(seen.paths("POST").filter((path) => path.startsWith("/v1/items/" + encodeURIComponent(id) + "/")), "the writes to the item").toEqual([]);
});

// The row obeys the list's rules as any row does (J91, J117). With the list
// shown and the menu not asked, the question is asked: its row comes at the
// list's end, under NEW, and no row that stood moves or changes; under a
// mouse at rest on the first row, the point under it reads as it read and
// takes his press in every frame. Then the question is answered in its
// pane: hera takes the item out of the stream, the row leaves, and no row
// over it moves.
test("theRowComesAtTheListsEndMovesNoRowAndLeavesWhenItsQuestionIsAnsweredAtTheTerminal", async ({ fresh }, info) => {
  test.setTimeout(TYPED_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  await answerMenuInThePane();
  const { page } = await typedDevice(fresh);
  try {
    await expect(page.getByTestId("row").first()).toBeVisible({ timeout: ROW_WAIT_MS });
    await page.waitForTimeout(SECOND_WORD_MS);
    await expect(question(page, MENU), "dev-menu asks nothing yet").toHaveCount(0);
    await waitedOut(page, LIST_SETTLE_MS);
    // A mouse at rest on the first row's own control.
    const first = page.locator('[data-testid="stream"] [data-testid="row"][data-item]').first().getByTestId("row-open");
    const at = await middleOf(first);
    if (!phone) await page.mouse.move(at.x, at.y);
    await waitedOut(page, LIST_SETTLE_MS);
    const endPoint = await watchPoint(page, at.x, at.y), endRows = await watchRows(page);

    // The question is asked: its row comes.
    openForm(MENU);
    const row = question(page, MENU);
    await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
    const id = (await row.getAttribute("data-item")) ?? "";
    await expect(markOf(row)).toHaveCount(1);
    await page.waitForTimeout(AFTER_MS);
    const came = await endRows(), point = await endPoint();
    expect(came.frames, "the frames read").toBeGreaterThan(10);
    expect([came.changed, came.came, came.last.slice(0, came.stood.length), came.last.at(-1)], "what changed of the rows that stood, what came, the rows that stood in their order, and the list's last row")
      .toEqual([[], [id], came.stood, id]);
    expect(await sectionOf(row), "the section of a row that came while the list was shown").toBe("new");
    if (!phone) expect([point.changed.filter((one) => !onlyItsAge(one)), point.replaced, point.takes],
      "what changed under the mouse but its age, the frames in which another element stood there, and whether it takes his press").toEqual([[], [], true]);

    // Answered in its pane: the row leaves, and nothing over it moves.
    const endLeft = await watchRows(page), endUnder = await watchPoint(page, at.x, at.y);
    await answerMenuInThePane();
    await expect(rowOf(page, id), "the row, its question answered at the terminal").toHaveCount(0, { timeout: ROW_WAIT_MS });
    await page.waitForTimeout(AFTER_MS);
    const left = await endLeft(), under = await endUnder();
    expect(movedOver(left, id), "what moved of the rows over it").toEqual([]);
    expect(left.last.filter((one) => left.stood.includes(one)), "the rows that stood, without it, in their order").toEqual(left.stood.filter((one) => one !== id));
    if (!phone) expect([under.changed.filter((one) => !onlyItsAge(one)), under.replaced, under.takes], "the point under the mouse as the row left").toEqual([[], [], true]);
    await expect(question(page, MENU)).toHaveCount(0);
  } finally {
    await answerMenuInThePane();
  }
});
