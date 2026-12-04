// A Claude session at its usage limit in a browser (the contracts' C8.24,
// CC-131; John's J149 of 2026-12-04: "You should be able to process this and
// present it to me as a poll question"). Claude Code stops at a limit and
// opens a menu, its rate-limit options, which is no call of the session's:
// nothing made a row of it, and one stood seven hours unseen. The gateway
// now reads the menu off the session's pane under the transcript's notice of
// the limit and makes an item of it, on the one session of the fixture fleet
// that is stopped in that menu, dev-limit (`limitMenu` of support/fleet.ts;
// `dev-fleet limit-menu`).
//
// THE SPEC NEEDS THE GATEWAY'S SIDE: the reader, the shaper, the executor and
// the fixture of agent-inbox e42597a0. On a gateway without them `dev-fleet
// limit-menu` is no command, and each case fails at its first line.
//
// What it holds, in both engines. The menu is a row of a protected poll,
// under its `!`, whose line is the menu's title; the two rows of the menu
// that the gateway knows are its buttons, each in the danger's outline; and
// the row that adds funds is no button: it is listed under them, with where
// it is answered, `Answer at the terminal`. On the item's own screen the
// title is the question, the program's notice of the limit the context, the
// two rows the answers in the danger's outline, none recommended, and the
// funds row is drawn with them and cannot be pressed, its reason under it;
// and nothing else of the screen is dead: no Reply, no Chat, no More, since
// the menu takes no text (J141: a control he cannot use is not drawn). A
// press on the funds row sends nothing, and the fixture's tripwire for that
// row is never written.
//
// Stop, pressed there, goes as any answer under its hold, `Answered Stop and
// wait for limit to\u2026 \u00B7 dev-limit` with its Undo; the receipt then says what
// the screen showed came of it, `Sent: the menu closed`, in no tone: the
// strip's neutral one, which reads neither as a failure nor as a success. A
// success is said only of a receipt whose state and code the page knows to
// be one (`SUCCEEDED` of src/core/item/answerFlow.ts), and hera says of this
// answer that it was sent and the menu seen gone, never that it was
// recorded. The menu is gone from the pane, the row leaves, and Read names
// what he answered by the row's label, with hera's time after it.
//
// And a menu in a pane too short to show it whole (C8.24: a short pane shows
// fewer rows than the menu has, with nothing that says so, so a menu of three
// rows is taken for whole only in a pane of 34 lines and more) is no row:
// the session is then one that Health names, under `Sessions whose questions
// hera cannot read`, with where its dialog is answered.
//
// Each case ends the session, whatever became of it, and closes its menu
// first: a session ended over an open menu leaves its item for hera to let
// go in her own time, a row that the cases after it would meet. What is
// typed into dev-limit's pane is hera's alone, Down, Up and Enter; but for a
// case that failed with its menu still open, which the test then cancels at
// the terminal, Escape, as John would there (`ended`).
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { expect, pairIn, test } from "./fixtures";
import { openHealth, openHistory, toTheStream } from "./support/appPage";
import { endLimitMenu, fleetFile, limitMenu, paneHeight, paneKeys, paneText } from "./support/fleet";
import { uniqueName } from "./support/gateway";
import { itemWrites, open, openStream, option, RECORDED_WAIT_MS, watch } from "./support/page";
import type { Watched } from "./support/page";

const LIMIT = "dev-limit";
// The menu's title, which is the item's question.
const ASK = "What do you want to do?";
// The menu's three rows as the fixture's pane draws them (the gateway's devfleet/panes.py, LIMIT_ROWS): the two that the gateway knows by their labels, and the one that adds funds.
const STOP = "Stop and wait for limit to reset", WAIT = "Wait here, then continue automatically at Dec 8 at 6pm", FUNDS = "Add funds to continue with usage credits";
// Stop as the strip and Read say it: its label, cut at a word past 28 characters (`optionSaid` of src/core/lines.ts).
const STOP_SAID = "Stop and wait for limit to\u2026";
// Where a row that the gateway does not know is answered, hera's line under it.
const AT_THE_TERMINAL = "Answer at the terminal";
// The program's notice of the limit, the transcript's newest record, which is the item's context (devfleet/panes.py, LIMIT_SAID).
const NOTICE = "You've hit your Fable limit \u00B7 resets Dec 8 at 6pm (America/Los_Angeles)";
// hera's receipt for a row of the menu taken and the menu seen gone (the gateway's vocab.py, `sent` with `menu_closed`).
const CLOSED = "Sent: the menu closed";
// What stands in the pane while the menu is open: its line of the keys.
const PANE_MENU = "Enter to confirm";
// The file that the fixture's pane writes when its funds row is taken (devfleet/panes.py, LIMIT_FUNDS_TRIPWIRE): no test may find it.
const TRIPWIRE = "LIMIT-FUNDS-CHOSEN";
// How long hera is given to read the menu off the session's record and its pane, and to let go of a row.
const LIMIT_WAIT_MS = 60_000;
// How long she is given to answer in the pane, a look before each key and two after Enter, after the device's hold of 5 s, and to say what came of it.
const RECEIPT_WAIT_MS = 5_000 + LIMIT_WAIT_MS + RECORDED_WAIT_MS;
// How long she looks at a menu that is not whole before Health names its session (C8.24, 60 s), and the page's next word of her health after that.
const UNREAD_WAIT_MS = 60_000 + LIMIT_WAIT_MS;
// How many lines a pane has that is too short for a menu of three rows to be taken for whole (C8.24: under 34), and still shows all of it.
const SHORT_PANE_LINES = 16;
// A test of the session: the pairing, the menu read, the answer and Read; or Health's minute.
const LIMIT_TEST_MS = 300_000;

// The rows of the list that are dev-limit's items.
function limitRows(page: Page): Locator {
  return page.locator('[data-testid="row"][data-item]').filter({ has: page.getByTestId("row-title").and(page.getByText(LIMIT, { exact: true })) });
}

// A device of the test's own, paired in `fresh`, at the stream, live, whose list holds no row of dev-limit's.
async function atTheStream(fresh: BrowserContext): Promise<Page> {
  const { page } = await pairIn(fresh, uniqueName("limit"));
  await openStream(page);
  await expect(limitRows(page), "no menu of dev-limit's stands from before").toHaveCount(0, { timeout: LIMIT_WAIT_MS });
  return page;
}

// The menu's row, once hera has read it: a protected poll's under its `!`, whose line is the menu's title; its buttons the two rows that the gateway knows,
// each an answer of its key in the danger's outline; and the funds row listed under them, no button, with where it is answered.
async function menuRow(page: Page): Promise<Locator> {
  const row = limitRows(page);
  await expect(row, "hera reads the menu, and its item is a row").toHaveCount(1, { timeout: LIMIT_WAIT_MS });
  await expect(row).toHaveAttribute("data-kind", "poll");
  await expect(row.getByTestId("row-line")).toHaveText(ASK);
  await expect(row.getByTestId("row-bang")).toHaveCount(1);
  await expect(row.getByTestId("row-open")).toHaveAccessibleName(/^Poll, blocking, protected, dev-limit, /);
  const buttons = row.getByTestId("row-options").getByRole("button");
  await expect(buttons).toHaveText([STOP, WAIT]);
  expect(await buttons.evaluateAll((all) => all.map((one) => [one.className, one.getAttribute("data-action")])), "the row's answers, each of the danger's outline")
    .toEqual([["btn btn--danger", "answer:1"], ["btn btn--danger", "answer:2"]]);
  // The funds row: words in a list, and nothing that takes a press holds them.
  const listed = row.getByTestId("row-listed");
  await expect(listed.getByTestId("row-listed-option")).toHaveText([FUNDS]);
  await expect(listed.getByTestId("row-listed-reason")).toHaveText(AT_THE_TERMINAL);
  await expect(listed.locator("button, a, input, [role='button']"), "the controls among the rows that are only listed").toHaveCount(0);
  await expect(row.getByRole("button", { name: /Add funds/ }), "a button of the row that names the funds row").toHaveCount(0);
  return row;
}

// The menu's own screen, opened from its row: the title as its question, the notice as its context, and the menu's three rows as its options in the danger's
// outline, none recommended: the two that the gateway knows his to press, and the funds row drawn with them, disabled, under hera's reason, which it names.
// With no Reply, no Chat, no More and nothing behind More options; and no other control of the screen that cannot be pressed. The item's id.
async function menuScreen(page: Page, row: Locator): Promise<string> {
  const id = await open(page, row);
  const item = page.getByTestId("item");
  await expect(page.getByTestId("panel-question")).toHaveText(ASK);
  await expect(page.getByTestId("item-header")).toHaveText(/^POLL ! \u00B7 dev-limit \u00B7 hera \u00B7 /);
  await expect(page.getByTestId("item-context")).toHaveText(NOTICE);
  const answers = page.getByTestId("option");
  await expect(answers.locator(".item-option-label")).toHaveText([STOP, WAIT, FUNDS]);
  // An answer takes no press for the settle time of a screen that has just come; then the two can be pressed, and the third never.
  await expect.poll(() => answers.evaluateAll((all) => all.map((one) => [one.classList.contains("btn--danger"), one.classList.contains("btn--primary"),
    one.getAttribute("data-key"), one.getAttribute("data-recommended"), (one as HTMLButtonElement).disabled])),
  "the three rows, each of the danger's outline, none the look's primary one: the two his to press, the funds row not").toEqual([
    [true, false, "1", "false", false], [true, false, "2", "false", false], [true, false, "3", "false", true]]);
  const reason = page.getByTestId("option-reason");
  await expect(reason).toHaveText([AT_THE_TERMINAL]);
  expect(await option(page, "3").getAttribute("aria-describedby"), "the funds row names its reason").toBe(await reason.getAttribute("id"));
  for (const absent of ["escape-reply", "escape-chat", "escape-more", "more-options"]) await expect(page.getByTestId(absent), absent + " is not drawn").toHaveCount(0);
  // Nothing else of the screen is dead: the funds row is its one control that cannot be pressed.
  expect(await item.locator("button:disabled, input:disabled, select:disabled, [aria-disabled='true']").evaluateAll((all) => all.map((one) => one.getAttribute("data-key"))),
    "the controls of the item's screen that cannot be pressed, by their option's key").toEqual(["3"]);
  return id;
}

// Stop, pressed on the menu's own screen: it goes under the device's hold, said by its label with its Undo; hera's receipt is then `Sent: the menu closed`,
// in the strip's neutral tone, neither a warning nor a success; and the pane, whose menu hera answered, shows no menu, under the notice still.
async function stopped(page: Page): Promise<void> {
  const strip = page.getByTestId("strip"), line = page.getByTestId("strip-line");
  expect(paneText(LIMIT), "the pane's menu stands until he answers").toContain(PANE_MENU);
  await option(page, "1").click();
  await expect(line).toHaveText("Answered " + STOP_SAID + " \u00B7 " + LIMIT);
  await expect(page.getByTestId("strip-undo")).toBeVisible();
  await expect(line).toHaveText(CLOSED, { timeout: RECEIPT_WAIT_MS });
  await expect(strip, "the tone of a receipt that says the answer was sent: none, which reads neither as a failure nor as a success").toHaveAttribute("data-tone", "neutral");
  await expect(page.getByTestId("strip-undo")).toHaveCount(0);
  await expect.poll(() => paneText(LIMIT), "the menu is gone from the pane").not.toContain(PANE_MENU);
  expect([paneText(LIMIT).includes(ASK), paneText(LIMIT).includes(NOTICE)], "the pane shows no menu's title, under the notice still").toEqual([false, true]);
}

// Read's row of the item `id`, which has left the Inbox: hera's line of his answer with Stop's label in its key's place and her time after it.
async function readRow(page: Page, id: string): Promise<Locator> {
  await toTheStream(page);
  await expect(limitRows(page), "the answered menu is no row of the Inbox").toHaveCount(0, { timeout: LIMIT_WAIT_MS });
  await openHistory(page);
  const row = page.locator('[data-testid="history-row"][data-item="' + id + '"]');
  await expect(row, "the menu's row of Read").toBeVisible({ timeout: LIMIT_WAIT_MS });
  await expect(row.getByTestId("history-row-title")).toHaveText(LIMIT);
  expect((await row.getByTestId("history-reason").textContent()) ?? "").toMatch(new RegExp("^Answered: " + STOP_SAID + " \u00B7 " + String.raw`\d+ s$`));
  return row;
}

// The session ended, whatever became of the test, its pane at the fleet's own height again. Where the test left the menu open, the menu is cancelled at its
// terminal first, as a case that looked at a menu it never answered does and as a failed one does, and its row given its time to leave, so that the case
// after this one meets no menu of this one's.
async function ended(page: Page): Promise<void> {
  try {
    paneHeight(LIMIT);
    if (paneText(LIMIT).includes(PANE_MENU)) {
      paneKeys(LIMIT, ["Escape"]);
      await expect.poll(() => paneText(LIMIT), "the pane takes Escape").not.toContain(PANE_MENU);
      await toTheStream(page);
      await expect(limitRows(page), "the row of a menu cancelled at its terminal goes").toHaveCount(0, { timeout: LIMIT_WAIT_MS });
    }
  } finally {
    endLimitMenu();
  }
}

// What a press on the funds row, where it stands and cannot be pressed, wrote to any item: nothing, and the fixture's tripwire for that row is not there.
async function fundsRowTakesNoPress(page: Page, seen: Watched): Promise<void> {
  const before = itemWrites(seen).length;
  await option(page, "3").click({ force: true });
  await page.waitForTimeout(1_500);
  expect(itemWrites(seen).slice(before), "what a press on the funds row wrote to an item").toEqual([]);
  expect(paneText(LIMIT), "the pane's menu stands").toContain(PANE_MENU);
  expect(fleetFile(TRIPWIRE), "the funds row's tripwire").toBe(false);
}

test("aLimitMenuIsAProtectedRowAndAnItemWhoseFundsRowCannotBePressedAndStopClosesIt", async ({ fresh }) => {
  test.setTimeout(LIMIT_TEST_MS);
  const seen = watch(fresh);
  const page = await atTheStream(fresh);
  try {
    limitMenu();
    const id = await menuScreen(page, await menuRow(page));
    await fundsRowTakesNoPress(page, seen);
    await stopped(page);
    // One answer was written, Stop's, by its key.
    expect(itemWrites(seen), "the writes to an item").toEqual(["/v1/items/" + id + "/answer"]);
    const row = await readRow(page, id);
    // The item's own screen, opened from its row of Read: its bar says the row's words, and offers no answer.
    const said = (await row.getByTestId("history-reason").textContent()) ?? "";
    await row.getByTestId("row-open").click();
    await expect(page.getByTestId("item")).toHaveAttribute("data-item", id);
    await expect(page.getByTestId("bar-line")).toHaveText(said);
    await expect(page.getByTestId("option")).toHaveCount(0);
    expect(fleetFile(TRIPWIRE), "the funds row's tripwire, at the case's end").toBe(false);
  } finally {
    await ended(page);
  }
});

// A menu in a pane too short for it (C8.24). The pane is made 16 lines high at once, before hera's next look at it: it still shows the menu whole, but a
// pane of that height may show fewer rows than a menu has, so hera takes no menu of three rows for whole there, makes no item of it, and after a minute
// of such looks names the session in her health. The Inbox has no row for it; Health's block of the sessions whose questions hera cannot read names
// it, by its title, with that its dialog could not be read and where it is answered.
test("aLimitMenuInAPaneTooShortForItIsNoRowAndHealthSaysItsDialogCouldNotBeRead", async ({ fresh }) => {
  test.setTimeout(LIMIT_TEST_MS);
  const page = await atTheStream(fresh);
  try {
    limitMenu();
    paneHeight(LIMIT, SHORT_PANE_LINES);
    expect(paneText(LIMIT), "the short pane shows the menu still").toContain(PANE_MENU);
    await openHealth(page);
    const block = page.locator('[data-testid="health-section"][data-section="unread_sessions"]');
    const named = block.getByTestId("health-row").filter({ has: page.getByTestId("health-label").and(page.getByText(LIMIT, { exact: true })) });
    await expect(named, "Health's row of dev-limit, among the sessions whose questions hera cannot read").toHaveCount(1, { timeout: UNREAD_WAIT_MS });
    await expect(named.getByTestId("health-value")).toHaveText(/^hera \u00B7 its dialog could not be read: answer at the terminal \u00B7 since [0-9]{1,2}:[0-9]{2}$/);
    await expect(block.locator("button, a, input, [role='button']"), "the controls of the block").toHaveCount(0);
    // And the Inbox has no row of it, through all of that minute and after it.
    await toTheStream(page);
    await expect(limitRows(page), "the rows of a menu that hera could not read whole").toHaveCount(0);
    expect(paneText(LIMIT), "nothing was typed into the pane: its menu stands").toContain(PANE_MENU);
    expect(fleetFile(TRIPWIRE), "the funds row's tripwire").toBe(false);
  } finally {
    await ended(page);
  }
});
