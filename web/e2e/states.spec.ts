// The states of the stream and of the item's screen that the fixture fleet
// cannot reach (the design's sections 8 and 11), in both engines: a form's
// step, a menu of more than four options, the row of a menu of seven, a
// steward that has not read the
// app's labels, an item that needs the pane, and the items of a host that
// cannot be reached. Each is drawn from a wire sample (test/fixtures/wire),
// joined to hera's own answer to the page's syncs on its way to the page
// (`join` of support/page.ts, by `alter`): the request is the page's own, signed, and hera's to judge, and
// the page reads the item as it reads any that a sync brings. hera holds no
// such item, so no test here sends her a write for one (the answers that two
// tests of CC-236 give are taken by the test itself, `takesAnswers`): what hera
// says to an answer to a form's step and to an option past the bar's four is judged in
// form.spec.ts, on the form and the menu of seven that the fleet opens
// (web/README.md, "The digest, judged by the gateway"). And two states
// that the fleet does reach and no other spec holds: an item that is resolved
// while it is read, and the count of the questions marked read at the end of
// a pass. And, by the parity pass's Task 33, case 44 of the reviews' list: an
// item of the fleet whose update cannot be read, twice, with a whole copy
// read between, which needs the pane until a copy read after the second
// update is held.
//
// A sample is kept by the page that was given it, in its cache, so each test
// of a sample pairs a profile of its own, which is removed with the test. An
// item that a test changes is served under the digest that is that version's
// own, by the client's own function, so that the page's check of the served
// digest holds (C5.1). The samples are items of the host `hera`, which a
// gateway without the fixture fleet reports as out of reach, their rows then
// gathered under its group: so every test here needs the fleet, the tests of
// a sample too.
import type { BrowserContext, Locator, Page, Route } from "@playwright/test";
import { fixture } from "../test/support/node";
import { expect, LIVE_WAIT_MS, paced, pairIn, takeLines, test } from "./fixtures";
import { digestOf, objectOf, withItem } from "./support/digest";
import { readEnv } from "./support/env";
import { MENU_OPEN, openForm, paneKeys, paneText, scan } from "./support/fleet";
import { uniqueName } from "./support/gateway";
import {
  ACT_WAIT_MS, actionsOf, alter, answersOf, backToTheStream, HAND_MS, itemWrites, join, keysOf, leaveTheList, member, middleOf, open, openItem, openStream, option, optionsStandInert, question,
  ROW_START, ROW_WAIT_MS, rowButton, rowOf, takeCutLines, takeSelectReports, watch,
} from "./support/page";

// Every opening of the page's stream.
const STREAMS = "**/v1/stream*";

// The sample `c17-poll`, a menu's routine poll of three options, by its id; and a second item made of it, under an id and a tag of its own.
const POLL = "qna:2b3b5c56de32";
const SECOND = { id: "qna:2b3b5c56de33", tag: "2805c8d5d9dfcc12", router: "2b3b5c56de33" };
// The sample `c17-steward`, whose steward has not read the app's labels, with the line hera gives for it.
const STEWARD = "stq:nix-steward:nix-4";
const NOT_READ = "Answer in the pane or on Discord: the steward has not read the app's label yet";
// The samples `clio-menu` and `clio-notice`, two items of one host.
const CLIO_MENU = "qna:c1c2c3c4c5c6";
const CLIO_NOTICE = "page:00112233445566778899aabbccddeeff";
// The browser's own line in the console for an answer of hera's that is a 422.
const UNPROCESSABLE_LINE = "Failed to load resource: the server responded with a status of 422 (Unprocessable Content)";
// The mark hera gives an item that is answered in the pane alone.
const NEEDS_PANE = "Labels differ: answer at the terminal.";
// For how long before now the host of the unreachable items has been out of reach.
const DOWN_FOR_MS = 3_600_000;

// What dev-menu's pane asks, and what dev-permission's pane shows while its dialog is open.
const MENU_QUESTION = "Which policy should be used for this evaluation?";
const DIALOG_OPEN = "Do you want to proceed?";
// The test of an item resolved while it is read waits for hera to find the pane answered.
const PANE_TEST_MS = 240_000;

// The wire sample `name` as the JSON object it is, with `over` in place of those members.
function sample(name: string, over: Record<string, unknown> = {}): Record<string, unknown> {
  const read: unknown = JSON.parse(fixture(name));
  return { ...objectOf(read), ...over };
}

// `item` under the digest that is its own, by the client's own function (support/digest.ts).
async function digested(item: Record<string, unknown>): Promise<Record<string, unknown>> {
  return { ...item, display_digest: await digestOf({ item }) };
}

// Six options, keyed 1 to 6, the fifth recommended.
function sixOptions(): Record<string, unknown>[] {
  return ["1", "2", "3", "4", "5", "6"].map((key) => ({ key, label: "Lane " + key, description: null, recommended: key === "5", enabled: true, disabled_reason: null }));
}

// As many options as `count`, keyed from 1, none recommended.
function plainOptions(count: number): Record<string, unknown>[] {
  return Array.from({ length: count }, (_, place) => ({ key: String(place + 1), label: "Lane " + String(place + 1), description: null, recommended: false, enabled: true, disabled_reason: null }));
}

// How far two measures of one length may differ, in CSS pixels.
const SAME_PX = 0.5;
// How long a test looks for a request that must not have gone.
const NOTHING_SENT_MS = 1_500;

// A page of a profile of the test's own, paired; it stands on Health.
async function paired(fresh: BrowserContext, name: string): Promise<Page> {
  return (await pairIn(fresh, uniqueName(name))).page;
}

// A question of the bridge that its editor answers (several choices: since CC-222 one tap answers a question of one), whose
// risk hera raises under the same opening while he has chosen in the editor: the editor goes with the version it was
// drawn for, and on the new one his choice is asked again before Send can send. Since CC-226 (John's J255 of 2026-12-21)
// there is no Review step: Send sends at once.
test("a direct answer needs his choice again when risk changes under the same opening", async ({ fresh, guard, browserName }) => {
  const seen = watch(fresh);
  const page = await paired(fresh, "direct-risk");
  const poll = sample("c17-poll", { direct: {
    v: 1, opening: "a".repeat(64), textLimit: 4000, commentLimit: 500,
    spec: { owner: "ask_user", questions: [{ question: "Pick a sample", options: [{ title: "Alpha" }, { title: "Beta" }],
      allowMultiple: true, allowFreeform: false, allowComment: false, allowSkip: false }] },
  } });
  const endFirst = await join(page, [await digested(poll)]);
  const waiting: Route[] = [];
  await page.route(STREAMS, route => { waiting.push(route); });
  await paced(page);
  await page.goto("/stream");
  await expect(rowOf(page, POLL)).toBeVisible({ timeout: ROW_WAIT_MS });
  await open(page, rowOf(page, POLL), "options");
  const editor = page.getByTestId("direct-questions");
  await expect(editor.getByTestId("send-direct"), "nothing chosen yet").toBeDisabled();
  await editor.getByRole("button", { name: "Beta" }).click();
  await expect(editor.getByTestId("send-direct")).toBeEnabled();
  await expect(editor.getByTestId("review-direct"), "no Review step").toHaveCount(0);
  await endFirst();
  const changed = { ...poll, rev: Number(poll["rev"]) + 1, risk: { level: "protected", rule: null, context_word: null } };
  await join(page, [await digested(changed)]);
  await expect.poll(() => waiting.length).toBeGreaterThan(0);
  for (const route of waiting.splice(0)) await route.abort("connectionreset");
  const changedBar = page.getByTestId("bar-changed");
  await expect(changedBar).toBeVisible({ timeout: LIVE_WAIT_MS });
  await expect(editor.getByTestId("send-direct")).toHaveCount(0);
  await changedBar.click();
  await expect(editor.getByRole("alert")).toContainText(/protected/i);
  await expect(editor.getByTestId("send-direct"), "the choice made on the version before went with it").toBeDisabled();
  await editor.getByRole("button", { name: "Beta" }).click();
  await expect(editor.getByTestId("send-direct")).toBeEnabled();
  expect(itemWrites(seen)).toEqual([]);
  if (browserName === "chromium") expect(takeLines(guard, "Failed to load resource: net::ERR_CONNECTION_RESET")).toBe(1);
});

// dev-permission's dialog answered, in its pane, where it still stands; and the pass that takes its card away.
async function answerDialogInThePane(): Promise<void> {
  if (paneText("dev-permission").includes(DIALOG_OPEN)) paneKeys("dev-permission", ["Enter"]);
  await expect.poll(() => paneText("dev-permission"), "dev-permission's pane has left its dialog").not.toContain(DIALOG_OPEN);
  scan();
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("aFormShowsItsStep", async ({ fresh }) => {
  const page = await paired(fresh, "step");
  await join(page, [await digested(sample("c17-poll", { form: { step: 1, steps: 3, review: false } }))]);
  await openStream(page);
  await open(page, rowOf(page, POLL));
  await expect(page.getByTestId("panel-step")).toHaveText("Question 1 of 2");
  await expect(page.getByTestId("option")).toHaveCount(3);
});

test("pastFourOptionsTheBarShowsFourAndTheSheetAll", async ({ fresh }, info) => {
  const seen = watch(fresh);
  const page = await paired(fresh, "six");
  // The poll with six options; and the same poll again as a protected one, on which a key arms and sends nothing.
  const protectedPoll = sample("c17-poll", {
    id: SECOND.id, tag: SECOND.tag, options: sixOptions(), risk: { level: "protected", rule: null, context_word: null },
    native: { ...objectOf(sample("c17-poll")["native"]), router_id: SECOND.router },
  });
  await join(page, [await digested(sample("c17-poll", { options: sixOptions() })), await digested(protectedPoll)]);
  await openStream(page);
  const options = page.getByTestId("option"), sheet = page.getByTestId("sheet"), item = page.getByTestId("item");

  // The bar shows four: the first three, and the recommended one in the fourth's place.
  await open(page, rowOf(page, POLL));
  await expect(options).toHaveCount(4);
  expect(await keysOf(options)).toEqual(["1", "2", "3", "5"]);
  await expect(option(page, "5")).toHaveAttribute("data-recommended", "true");
  // More options opens the sheet of all six, in the producer's order.
  await page.getByTestId("more-options").click();
  await expect(sheet).toBeVisible();
  await expect(sheet).toHaveAttribute("data-sheet", "more-options");
  await expect(sheet.getByTestId("sheet-option")).toHaveCount(6);
  expect(await keysOf(sheet.getByTestId("sheet-option"))).toEqual(["1", "2", "3", "4", "5", "6"]);
  await sheet.getByTestId("sheet-close").click();
  await expect(sheet).toHaveCount(0);
  await expect(options).toHaveCount(4);

  // With a keyboard: on the item that arms, 6 shows the option it armed beside the bar's four, in its place, and
  // Escape lets it go. A routine item arms nothing, so its bar never shows a fifth: a key there answers, and no
  // answer to an item that hera does not hold is sent here.
  if (!info.project.name.endsWith("-phone")) {
    await open(page, rowOf(page, SECOND.id));
    await expect(options).toHaveCount(4);
    await page.waitForTimeout(HAND_MS);
    await page.keyboard.press("6");
    await expect(option(page, "6")).toHaveAttribute("data-armed", "true");
    await expect(options).toHaveCount(5);
    expect(await keysOf(options)).toEqual(["1", "2", "3", "5", "6"]);
    await expect(page.getByTestId("bar-confirm")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(options).toHaveCount(4);
    await expect(item.locator("[data-armed]")).toHaveCount(0);
    await expect(item).toHaveAttribute("data-item", SECOND.id);
  }
  expect(itemWrites(seen), "nothing was written to an item that hera does not hold").toEqual([]);
});

// More options opens with the focus on its close control, never on an option (S6.4; case 14 of the reviews' list,
// its focus half): the sheet is opened by Return on its button, and a Return that follows it, as one held a moment
// too long would, lands on what has the focus in the sheet. It closes the sheet, and answers nothing. The poll is a
// routine one, on which a press of an option would answer at once.
test("moreOptionsOpensOnItsCloseControlAndReturnThereSendsNothing", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a keyboard");
  const seen = watch(fresh);
  const page = await paired(fresh, "more");
  await join(page, [await digested(sample("c17-poll", { options: sixOptions() }))]);
  await openStream(page);
  const sheet = page.getByTestId("sheet");
  await open(page, rowOf(page, POLL));
  await page.waitForTimeout(HAND_MS);
  await page.getByTestId("more-options").focus();
  await page.keyboard.press("Enter");
  await expect(sheet).toHaveAttribute("data-sheet", "more-options");
  await expect(sheet.getByTestId("sheet-option")).toHaveCount(6);
  for (const one of await sheet.getByTestId("sheet-option").all()) await expect(one).toBeEnabled();
  await expect(sheet.getByTestId("sheet-close")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(sheet).toHaveCount(0);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(itemWrites(seen), "Return on the sheet as it opened answered nothing").toEqual([]);
  await expect(page.getByTestId("item")).toHaveAttribute("data-item", POLL);
  await expect(page.getByTestId("item")).toHaveAttribute("data-bar", "options");
});

// Case 11 of the reviews' list, its More options half, and the rest of case 14 (S6.4; the design, section 8: under
// an open sheet only Escape reaches the screen behind it). The poll is a routine one, on which a digit answers at
// once and E marks read: with More options open over it neither writes anything, and the sheet stands with its
// six options. Escape closes the sheet and leaves the item; and the focus is then on More options, the control
// that opened the sheet. Drop's confirmation is held in the same way by the test of this name in zz-steward.spec.ts.
test("underMoreOptionsAndUnderDropsConfirmationADigitAndESendNothing", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a keyboard");
  const seen = watch(fresh);
  const page = await paired(fresh, "under");
  await join(page, [await digested(sample("c17-poll", { options: sixOptions() }))]);
  await openStream(page);
  const sheet = page.getByTestId("sheet"), item = page.getByTestId("item"), opener = page.getByTestId("more-options");
  await open(page, rowOf(page, POLL));
  await page.waitForTimeout(HAND_MS);
  await opener.click();
  await expect(sheet).toHaveAttribute("data-sheet", "more-options");
  await expect(sheet.getByTestId("sheet-option")).toHaveCount(6);
  for (const one of await sheet.getByTestId("sheet-option").all()) await expect(one).toBeEnabled();

  // A digit and E under the sheet: nothing is written, the sheet stands, and the item under it is as it was.
  await page.keyboard.press("1");
  await page.keyboard.press("e");
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(itemWrites(seen), "a digit and E under More options wrote nothing").toEqual([]);
  await expect(sheet).toHaveAttribute("data-sheet", "more-options");
  await expect(sheet.getByTestId("sheet-option")).toHaveCount(6);

  // Escape closes the sheet and leaves the item, and the control that opened the sheet has the focus again.
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(item).toHaveAttribute("data-item", POLL);
  await expect(item).toHaveAttribute("data-bar", "options");
  await expect(opener).toBeFocused();
  expect(itemWrites(seen), "and Escape wrote nothing").toEqual([]);
});

// The coordinator's ruling Q27. A row of more than three options drew its buttons across its whole first line,
// More options in its words among them: at 390 they began 18 CSS pixels from the row's edge and at 1,440 43 from
// it, a press meant to open the row landed on an answer under a pointer that hovers, and in Chromium with touch the
// row's start opened nothing. Such a row had the buttons of a row of three from then on. Since J82 no answer stands
// at a row's end at all: a question's options are buttons under its lines, four at the most and then More options,
// in its words, and the buttons at the row's end are the same on every row, Mark read, Flag and the menu's More. So the
// row of seven has, at its end, the buttons of the row of three still, and what Q27 protects is held as it was:
// they begin no nearer the row's start, a press at the row's start opens it, and the options, which are many, stand
// under the first line and inside the row's width.
test("aRowOfSevenOptionsHasTheButtonsOfARowOfThreeAndOpensAtItsStart", async ({ fresh }, info) => {
  const seen = watch(fresh);
  const page = await paired(fresh, "seven");
  // The poll with seven options; and the same poll again with three, under an id of its own.
  const three = sample("c17-poll", { id: SECOND.id, tag: SECOND.tag, options: plainOptions(3), native: { ...objectOf(sample("c17-poll")["native"]), router_id: SECOND.router } });
  await join(page, [await digested(sample("c17-poll", { options: plainOptions(7) })), await digested(three)]);
  await openStream(page);
  const wide = rowOf(page, POLL), narrow = rowOf(page, SECOND.id), item = page.getByTestId("item");
  await expect(wide).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(narrow).toBeVisible({ timeout: ROW_WAIT_MS });

  // The seven options' row: its first four options and More options, in its words, under its lines; and at its
  // end Mark read, Flag and the menu's More, as on the row of three, whose options are its three.
  expect(await actionsOf(wide)).toEqual(["answer:1", "answer:2", "answer:3", "answer:4", "more", "read", "flag"]);
  expect(await actionsOf(narrow)).toEqual(["answer:1", "answer:2", "answer:3", "read", "flag"]);
  const more = rowButton(wide, "more");
  await expect(more).toHaveAccessibleName("More options");
  await expect(more).toHaveText("More options");
  await expect(wide.getByTestId("row-more")).toHaveCount(1);
  await expect(narrow.getByTestId("row-more")).toHaveCount(1);
  // Its end's buttons stand where the three options' row has its own: they begin no nearer the row's start, end at the
  // row's end, and stand on one line.
  const box = async (row: Locator): Promise<{ row: { x: number; y: number; width: number }; buttons: { x: number; y: number; width: number; height: number } }> => {
    const whole = await row.boundingBox(), buttons = await row.locator(".row-actions").boundingBox();
    if (whole === null || buttons === null) throw new Error("the row is not drawn");
    return { row: whole, buttons };
  };
  const seven = await box(wide), plain = await box(narrow);
  expect(seven.buttons.x - seven.row.x, "where the seven options' buttons begin, against the three options'").toBeGreaterThanOrEqual(plain.buttons.x - plain.row.x - SAME_PX);
  expect(Math.abs(seven.buttons.x + seven.buttons.width - (plain.buttons.x + plain.buttons.width)), "where the two rows' buttons end").toBeLessThanOrEqual(SAME_PX);
  expect(Math.abs(seven.buttons.height - plain.buttons.height), "the height of the two rows' buttons").toBeLessThanOrEqual(SAME_PX);
  // The options stand in a block of their own: under the row's own control, which is its lines, and inside the
  // row's width, on as many lines as they need; and each option's button stands inside that block.
  for (const row of [wide, narrow]) {
    const whole = await row.boundingBox(), control = await row.getByTestId("row-open").boundingBox(), block = await row.getByTestId("row-options").boundingBox();
    if (whole === null || control === null || block === null) throw new Error("the row is not drawn");
    expect(block.y, "the options begin under the row's lines").toBeGreaterThanOrEqual(control.y + control.height - SAME_PX);
    expect([block.x >= whole.x - SAME_PX, block.x + block.width <= whole.x + whole.width + SAME_PX], "the options keep to the row's width").toEqual([true, true]);
    for (const option of await row.getByTestId("row-options").getByTestId("row-action").all()) {
      const one = await option.boundingBox();
      if (one === null) throw new Error("an option's button is not drawn");
      expect([one.x >= block.x - SAME_PX, one.x + one.width <= block.x + block.width + SAME_PX, one.y >= block.y - SAME_PX], "an option's button stands inside the options' block").toEqual([true, true, true]);
    }
  }
  // Under a pointer that hovers the row's buttons take the pointer, and what is left of the first line before them
  // is the row's own control: at the row's start and just before the buttons it is the row's control that a press
  // meets, and inside the buttons it is one of them. Without a pointer over the row the buttons take none, and a
  // press anywhere on the row is the row's: that is the press at the row's start, below.
  if (!info.project.name.endsWith("-phone")) {
    await wide.hover();
    const inside = seven.buttons.x - seven.row.x + 8;
    for (const [x, met] of [[ROW_START.x, "row-open"], [inside - 16, "row-open"], [inside, "row-action"]] as const) {
      const hit = await wide.evaluate((row, at) => {
        const frame = row.getBoundingClientRect(), found = document.elementFromPoint(frame.left + at.x, frame.top + at.y);
        const control = found?.closest("button") ?? null;
        return control !== null && row.contains(control) ? control.getAttribute("data-testid") : null;
      }, { x, y: ROW_START.y });
      expect(hit, "the control on the hovered row's first line, " + String(x) + " px from its start").toBe(met);
    }
  }

  // A press at the row's start opens it, in every project; and under a pointer that hovers, so does More options.
  await open(page, wide);
  if (!info.project.name.endsWith("-phone")) {
    await open(page, narrow);
    await wide.hover();
    await more.click();
    await expect(item).toHaveAttribute("data-item", POLL);
  } else {
    await backToTheStream(page);
  }
  expect(itemWrites(seen), "nothing was written to an item that hera does not hold").toEqual([]);
});

// A steward's question is no row of the Inbox since J125 (John's word of 2026-12-03: "Just omit all conductor and steward messages
// altogether"): the case opens the sample by the link to its tag, where it opened its row.
test("aStewardThatHasNotReadItsLabelsOffersMoreAndThePane", async ({ fresh }) => {
  const page = await paired(fresh, "steward");
  const steward = sample("c17-steward");
  await join(page, [await digested(steward)]);
  await openStream(page);
  await expect(page.getByTestId("stream-title")).toHaveText(/^Inbox/, { timeout: ROW_WAIT_MS });
  await expect(rowOf(page, STEWARD), "the steward's question is no row").toHaveCount(0);
  const options = page.getByTestId("option");
  await page.goto("/item/" + String(steward["tag"]));
  await expect(page.getByTestId("item")).toHaveAttribute("data-item", STEWARD, { timeout: ROW_WAIT_MS });
  await expect(page.getByTestId("item")).toHaveAttribute("data-bar", "stewardNotReady");
  await expect(page.getByTestId("bar-reason")).toHaveText(NOT_READ);
  // Both options stand under the reason, and neither takes a tap.
  await expect(options).toHaveCount(2);
  expect(await keysOf(options)).toEqual(["A", "B"]);
  for (const one of await options.all()) await expect(one).toBeDisabled();
  // More, which answers nothing, and the pane are the ways on.
  await expect(page.getByTestId("escape-more")).toBeEnabled();
  await expect(page.getByTestId("bar-pane")).toBeEnabled();
});

// J123 (John's word of 2026-12-03: "I should never see entries in the inbox that I cannot interact with, unless they are critical notices"):
// an item hera marks as answered at its terminal alone is no row of the Inbox, where until that day its row said `answer at the
// terminal` and its screen read hera's line in the answers' place. The same poll under another id, with no such mark, is a row beside
// it; the Inbox's title counts the rows it lists, so the marked one is in no number either.
test("anItemThatNeedsThePaneIsNoRowOfTheInbox", async ({ fresh }) => {
  const page = await paired(fresh, "pane");
  const poll = sample("c17-poll");
  const plain = { ...poll, id: SECOND.id, tag: SECOND.tag, native: { ...objectOf(poll["native"]), router_id: SECOND.router } };
  await join(page, [await digested({ ...poll, marks: { ...objectOf(poll["marks"]), needs_pane: NEEDS_PANE } }), await digested(plain)]);
  await openStream(page);
  await expect(rowOf(page, SECOND.id)).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(answersOf(rowOf(page, SECOND.id))).toHaveCount(3);
  await expect(rowOf(page, POLL)).toHaveCount(0);
  const rows = await page.getByTestId("row").count();
  await expect(page.getByTestId("stream-title")).toHaveText("Inbox " + String(rows));
});

// The owner's ruling of 2026-11-30, on a question of a terminal's dialog that he met on his phone: its screen said
// the question twice, listed no option and sent him to a pane he could do nothing in. Such an item, as hera serves
// one: its context a terminal's raw capture, which repeats the question and the options, and its two options each
// disabled under hera's reason. Until J123 its row listed the options in plain words with the one reason, and no
// button; since John's word of 2026-12-03 ("I should never see entries in the inbox that I cannot interact with")
// such an item, which hera marks `needs_pane`, is no row of the Inbox, and its screen is come to by a link to its
// tag. The screen says the question once, as its heading; lists both options, the first with its description, and
// under them the reason; keeps the capture under them, shut, until its label is pressed, which opens it in place;
// and offers the terminal's view under that name.
test("aTerminalsQuestionIsSaidOnceWithItsOptionsListedAndItsCaptureShut", async ({ fresh }) => {
  const page = await paired(fresh, "capture");
  const poll = sample("c17-poll");
  const served = "Answer at the terminal: ares-pipeline on hera";
  const ask = "Finish the checkpoint before the session is paused?";
  const capture = ask + "\n\nThe checkpoint holds six segments, two of them unwritten.\n\n  1. Yes, finish the checkpoint\n  2. Keep paused\n\nContext (6 lines) - ctrl+e expand";
  const option = (key: string, label: string, description: string | null) => ({ key, label, description, recommended: false, enabled: false, disabled_reason: served });
  await join(page, [await digested({ ...poll, ask, context: capture, context_format: "pane",
    options: [option("1", "Yes, finish the checkpoint", "Writes the two segments, then stops."), option("2", "Keep paused", null)],
    marks: { ...objectOf(poll["marks"]), needs_pane: NEEDS_PANE } })]);
  await openStream(page);
  // The Inbox has drawn its list, and lists no row of the item.
  await expect(page.getByTestId("stream-title")).toHaveText(/^Inbox \d+$/, { timeout: ROW_WAIT_MS });
  await expect(rowOf(page, POLL)).toHaveCount(0);
  // Its screen, by the link to its tag.
  await page.goto("/item/" + String(poll["tag"]));
  const item = page.getByTestId("item"), box = item.getByTestId("item-capture"), label = item.getByTestId("item-capture-toggle");
  await expect(item).toHaveAttribute("data-item", POLL, { timeout: ROW_WAIT_MS });
  await expect(item).toHaveAttribute("data-bar", "needsPane");
  await expect(item.getByTestId("panel-question")).toHaveText([ask]);
  await expect(item.locator('[data-testid="item-options"] li')).toHaveText([/^1Yes, finish the checkpointWrites the two segments, then stops\.$/, /^2Keep paused$/]);
  await expect(item.getByTestId("item-options-reason")).toHaveText(served);
  await expect(item.getByTestId("option")).toHaveCount(0);
  await expect(item.getByTestId("bar-pane")).toHaveText("Terminal view");
  // The capture is shut: its label shows, and its text does not.
  await expect(label).toHaveText("Terminal capture");
  await expect(label).toHaveAttribute("aria-expanded", "false");
  await expect(box.getByTestId("item-context")).toHaveCount(0);
  // The order down the page (J124, John's word of 2026-12-03: "Title, Metadata, Buttons, Description"): the question, the header's lines, the bar with the
  // marks and the other actions, and then the options, their reason and the capture's label. Until that day the bar stood last, at the pane's foot.
  const tops = await item.evaluate((root) => ["panel-question", "item-header", "bar", "item-options", "item-options-reason", "item-capture-toggle"]
    .map((id) => Math.round(root.querySelector('[data-testid="' + id + '"]')?.getBoundingClientRect().top ?? -1)));
  expect([tops.every((top) => top >= 0), tops], "each part is drawn, one under another").toEqual([true, [...tops].sort((a, b) => a - b)]);
  expect(new Set(tops).size).toBe(tops.length);
  // Pressed, it opens in place: the terminal's own text, under the options still, and the question is said by the page once.
  await label.click();
  await expect(label).toHaveAttribute("aria-expanded", "true");
  await expect(box.getByTestId("item-context")).toContainText("ctrl+e expand");
  // Its long lines wrap inside the box: nothing of the text lies past the box's right edge, and the box scrolls nowhere sideways.
  expect(await box.locator("pre").evaluate((pre) => [pre.scrollWidth <= pre.clientWidth, getComputedStyle(pre).whiteSpace]), "the capture's text keeps to its box").toEqual([true, "pre-wrap"]);
  await expect(item.getByTestId("panel-question")).toHaveCount(1);
});

// John's word of 2026-11-30, as he met it on a phone, 390 by 664: a question of six lines over three options whose
// descriptions run to seven lines each. The scrolling part showed the header and four lines of the question, cut,
// over a panel that scrolled in itself. Such an item is one page: the whole question, the header's lines (J124,
// his word of 2026-12-03: "Title, Metadata, Buttons, Description"; the header stood over the question until then),
// and then the options as buttons in the flow, one scroller for all of it, the panel a part of the page with no
// scroll of its own. It is come to here as the next item of a pass, with the undo strip standing: the strip stands in the foot
// band (J95), the pane's last part, and takes no room over the item, so that its going moves nothing; the question
// reads whole from the top; and at the page's end the last option and what stands under it are clear of the strip,
// and take a press once the item has stood. An item that fits keeps its panel pinned, as the poll before it does in a taller window, and
// the screen follows the window as it changes.
test("aLongItemReadsAsOnePageFromItsQuestionToItsOptions", async ({ fresh, guard, browserName }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: one column");
  const page = await paired(fresh, "page");
  const poll = sample("c17-poll");
  const ask = "Question 1 of 7. The target is one user's generation after the 18,000-token headline prompt: 104 tok/s, confirmed today at 83.8, the newest stack about 86 to 88. "
    + "Which measure should the gain be counted on before anything more is built?";
  const long = (key: string, label: string, description: string) => ({ key, label, description, recommended: key === "1", enabled: true, disabled_reason: null });
  const options = [
    long("1", "Only with agent turns", "The gain counts only as measured on recorded coding-agent turns; the headline prompt's copy figure is reported beside it, labelled "
      + "text-dependent. Trade-off: on agent turns the lever is priced at +4 % to +10 %, so this route alone will not reach 104; it also needs your rule for crash reports."),
    long("2", "Count it on the headline", "The target is read literally: whatever a sealed timed series on the headline prompt shows, counts. I build that series next. "
      + "Trade-off: the report's figure would rest on one unusually repetitive text, and two outside reviewers called this benchmark gaming."),
    long("3", "Both, reported apart", "Each figure is measured and reported under its own name, and neither is called the result. Trade-off: the series takes twice the "
      + "machine time, the report is longer, and the question of which one decides the next lever stays open until you rule on it."),
  ];
  const next = sample("c17-poll", { id: SECOND.id, tag: SECOND.tag, ask, context: null, since: "2026-11-07T22:08:09.000Z", native: { ...objectOf(poll["native"]), router_id: SECOND.router }, options });
  await join(page, [await digested(poll), await digested(next)]);
  // hera's answer to the first poll's answer: held, for thirty seconds from now, so that the strip stands.
  await page.route((url) => url.pathname === "/v1/items/" + POLL + "/answer", (route) => route.fulfill({ status: 202, contentType: "application/json",
    body: JSON.stringify({ hold_id: "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", due_at: new Date(Date.now() + 30_000).toISOString().replace(/\.\d+Z$/, ".000Z"), op: "answer", target: POLL,
      answer_id: null, message_id: null, replayed: false, receipt: null }) }));
  await openStream(page);
  const row = rowOf(page, POLL);
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  // The pass is held to the two polls by the stream's filter, their group, so that the item it comes to is the test's own whatever the fleet asks.
  await page.getByTestId("filter-open").click();
  await page.getByTestId("filter-group").selectOption({ label: "my-sessions" });
  await page.getByTestId("filter-done").click();
  await expect(page.getByTestId("row")).toHaveCount(2);
  await takeSelectReports(guard, browserName, 1);
  await open(page, row, "options");
  const item = page.getByTestId("item");
  // In the project's own window, 844 tall, the poll of three short options fits: its panel is pinned, under the title and over what scrolls (J124).
  await expect(item).not.toHaveAttribute("data-flow", "true");
  expect(await item.evaluate((root) => root.querySelector(":scope > .panel") !== null), "an item that fits keeps its panel pinned").toBe(true);
  // A window too short for it, 560 tall: the same poll fits no longer, and the screen follows the window by itself. It did so at 664 until J116 (John's
  // ruling of 2026-12-02), since which an item's page has no navigation under it and no room for the freshness line under its bar, and what they took is
  // the item's. Then a phone's window with its browser's bars, 664 tall, John's own of 2026-11-30, in which the long item is read.
  await page.setViewportSize({ width: 390, height: 560 });
  await expect(item).toHaveAttribute("data-flow", "true");
  await page.setViewportSize({ width: 390, height: 664 });
  await page.waitForTimeout(HAND_MS);
  await item.locator('[data-testid="option"][data-key="2"]').tap();
  await expect(page.getByTestId("strip-undo")).toBeVisible({ timeout: ACT_WAIT_MS });
  // The screen goes on at the tap (J104), to the other poll, while the strip stands.
  await expect(item).toHaveAttribute("data-item", SECOND.id, { timeout: ACT_WAIT_MS });
  await expect(item.getByTestId("panel-question")).toHaveText(ask);
  // The long item is one page.
  await expect(item).toHaveAttribute("data-flow", "true");
  await expect(item.getByTestId("option")).toHaveCount(3);
  const rem = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
  const read = (): Promise<{ inPage: boolean; panelScrolls: boolean; pageScrolls: boolean; lines: number; headWhole: boolean; askWhole: boolean; order: number[]; scrollerTop: number;
    roomTop: number; stripInBand: boolean; wide: boolean; lastClear: boolean; escapesClear: boolean }> => item.evaluate((root) => {
    const part = (id: string): Element => {
      const found = root.querySelector(id);
      if (found === null) throw new Error("the item's screen lacks " + id);
      return found;
    };
    const scroller = part(".item-scroll"), panel = part('[data-testid="panel"]'), head = part('[data-testid="item-header"]').getBoundingClientRect();
    const asked = part('[data-testid="panel-question"]'), strip = part('[data-testid="strip"]').getBoundingClientRect(), box = scroller.getBoundingClientRect();
    const all = [...root.querySelectorAll('[data-testid="option"]')].map((option) => option.getBoundingClientRect()), last = all[all.length - 1];
    const escapes = part(".item-escapes").getBoundingClientRect(), ask = asked.getBoundingClientRect(), pane = root.getBoundingClientRect();
    const band = part(":scope > .foot-band").getBoundingClientRect();
    const room = root.querySelector(":scope > .freshness-room")?.getBoundingClientRect().bottom ?? root.querySelector(":scope > .bar")?.getBoundingClientRect().bottom ?? -1;
    return { inPage: panel.parentElement === scroller, panelScrolls: panel.scrollHeight > panel.clientHeight + 1 || ["auto", "scroll"].includes(getComputedStyle(panel).overflowY),
      pageScrolls: scroller.scrollHeight > scroller.clientHeight, lines: Math.round(ask.height / parseFloat(getComputedStyle(asked).lineHeight)),
      headWhole: head.top >= box.top && head.bottom <= box.bottom, askWhole: ask.top >= box.top && ask.bottom <= Math.min(box.bottom, strip.top),
      order: [ask.top, head.top, ...all.map((one) => one.top), escapes.top].map(Math.round), scrollerTop: Math.round(box.top), roomTop: Math.round(room),
      stripInBand: Math.abs(band.bottom - pane.bottom) <= 1 && strip.height > 0 && strip.top >= band.top - 1 && strip.bottom <= band.bottom + 1 && box.bottom <= band.top + 1, wide: document.documentElement.scrollWidth > window.innerWidth || scroller.scrollWidth > scroller.clientWidth,
      lastClear: last !== undefined && last.bottom <= strip.top + 1 && last.top >= box.top, escapesClear: escapes.bottom <= strip.top + 1 };
  });
  const top = await read();
  expect([top.inPage, top.panelScrolls, top.pageScrolls, top.wide], "one scroller holds the panel, which scrolls in nothing of its own: " + JSON.stringify(top)).toEqual([true, false, true, false]);
  expect(top.lines, "the question runs to six lines or so").toBeGreaterThanOrEqual(5);
  expect([top.headWhole, top.askWhole], "the header and the whole question read from the top, over the strip: " + JSON.stringify(top)).toEqual([true, true]);
  expect(top.order, "the question, the header, each option and what is under them, one under another").toEqual([...top.order].sort((a, b) => a - b));
  // The strip takes no room over the item: what scrolls begins right under the bar, where an item's page in one column has no room for the
  // freshness line (J116), and ends above the foot band, the pane's last part, in which the strip stands.
  expect([top.stripInBand, Math.abs(top.scrollerTop - top.roomTop) <= 1], "the strip stands in the band at the pane's foot: " + JSON.stringify(top)).toEqual([true, true]);
  expect(rem).toBeGreaterThan(0);
  // At the page's end the last option, and Reply and Chat under it, are clear of the strip; and the options take a press once the item has stood.
  await item.locator(".item-scroll").evaluate((scroller) => scroller.scrollTo(0, scroller.scrollHeight));
  const end = await read();
  expect([end.lastClear, end.escapesClear], "the page's last controls are clear of the strip: " + JSON.stringify(end)).toEqual([true, true]);
  await expect(item.getByTestId("option").last()).toBeEnabled();
  await expect(item.getByTestId("option").last()).toBeInViewport({ ratio: 1 });
});

// C8.19's typed answer (John's word of 2026-11-30): an item whose Reply hera enables via `native-text` takes John's
// own answer, typed into the session's question. The sample is served so; hera holds no such item, so its answers
// to the Reply are the test's own, in hera's words. Reply opens the one-line sheet, which says the limit of 500; a
// line break typed there is refused at Send with the text kept, and nothing is sent; hera's 422 keeps the sheet open
// with the text and its line; and the text sent again is held, the same call and body as any Reply's, with its Undo.
test("aTypedAnswerGoesFromTheReplySheetAsOneLine", async ({ fresh, guard }) => {
  const seen = watch(fresh);
  const page = await paired(fresh, "typed");
  const poll = sample("c17-poll");
  await join(page, [await digested({ ...poll, escapes: { ...objectOf(poll["escapes"]), reply: { enabled: true, via: "native-text", reason: null },
    chat: { enabled: false, via: null, reason: "A typed answer: answer at the terminal" } } })]);
  const secret = "Not sent: the answer looks like it holds a secret; type it at the terminal";
  const answers: { status: number; body: Record<string, unknown> }[] = [
    { status: 422, body: { error: { code: "secret_text", reason: secret, args: {}, retry_after_s: null } } },
  ];
  const sent: Record<string, unknown>[] = [];
  await page.route((url) => url.pathname === "/v1/items/" + POLL + "/reply", async (route) => {
    const body = objectOf(route.request().postDataJSON() as unknown);
    sent.push(body);
    const next = answers.shift() ?? { status: 202, body: { hold_id: "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", due_at: new Date(Date.now() + 30_000).toISOString().replace(/\.\d+Z$/, ".000Z"),
      op: "reply", target: POLL, answer_id: null, message_id: body["message_id"], replayed: false,
      receipt: { state: "held", code: null, text: "Replied \u00B7 ares-pipeline \u00B7 Undo", at: null } } };
    await route.fulfill({ status: next.status, contentType: "application/json", body: JSON.stringify(next.body) });
  });
  await openStream(page);
  await open(page, rowOf(page, POLL), "options");
  const reply = page.getByTestId("escape-reply"), field = page.getByTestId("sheet-text"), line = page.getByTestId("sheet-line"), send = page.getByTestId("sheet-send");
  await expect(reply).toBeEnabled();
  // The live Reply stands alone: the Chat hera greys on such an item, and its reason, are not drawn under it.
  await expect(page.getByTestId("escape-chat")).toHaveCount(0);
  await expect(page.getByTestId("item").locator(".option-reason")).toHaveCount(0);
  await reply.click();
  await expect(page.getByTestId("sheet-hint")).toHaveText("One line, at most 500 characters");
  // Two lines: refused on the device, the text kept, nothing sent.
  await field.fill("Use the staging lock\nand keep the index");
  await send.click();
  await expect(line).toHaveText("One line only: no line break or tab.");
  await expect(field).toHaveValue("Use the staging lock\nand keep the index");
  // More than five hundred: the same.
  await field.fill("x".repeat(501));
  await send.click();
  await expect(line).toHaveText("Too long: at most 500 characters.");
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(sent).toHaveLength(0);
  // One line: hera refuses it for what it holds, and the sheet stays open on the text with hera's line.
  const said = "Use the staging lock, and keep the index.";
  await field.fill(said);
  await expect(line).toHaveCount(0);
  await send.click();
  await expect(line).toHaveText(secret);
  await expect(field).toHaveValue(said);
  // Sent again, hera takes it: the Reply's own call and body, held, with its Undo.
  await send.click();
  await expect(page.getByTestId("sheet")).toHaveCount(0);
  await expect(page.getByTestId("strip-undo")).toBeVisible({ timeout: ACT_WAIT_MS });
  await expect(page.getByTestId("strip-line")).toContainText("Replied");
  expect(sent.map((body) => [Object.keys(body).sort().join(), body["text"]])).toEqual([["display_digest,hold_ms,message_id,text", said], ["display_digest,hold_ms,message_id,text", said]]);
  expect(sent[0]?.["message_id"], "the refusal bound nothing: the text went again under its id").toBe(sent[1]?.["message_id"]);
  expect(seen.responses("POST", "/reply").map((answer) => answer.status)).toEqual([422, 202]);
  // The browser's own line for hera's 422 is the test's doing.
  const unprocessable = guard.console.filter((written) => /status of 422/.test(written)).length;
  expect(unprocessable).toBeLessThanOrEqual(1);
  guard.console.splice(0, guard.console.length, ...guard.console.filter((written) => !/status of 422/.test(written)));
});

// C8.18's review (John's word of 2026-11-30): the last step of a session's own call of several questions asks
// `Submit these answers?` with one option. Its row says that it is the review; its screen says the question once,
// offers the one button that submits, filled, under the word `Review`, and under the button lists every question
// with its answer under it, plainly (J124, John's word of 2026-12-03: "Title, Metadata, Buttons, Description"; the
// answers stood over the button until then). Since his word of the same day, "I never want to see an Inbox entry
// whose only button is "Submit answers"" (3aa75d6e), the session submits such a review for him and lists no row of
// it; one whose submit hera refuses is listed after all, with its button, and that is the review read here: hera
// holds no such item and answers the session's one submit with 404. Nothing is pressed.
test("aFormsReviewListsTheAnswersUnderOneSubmit", async ({ fresh, guard }) => {
  const seen = watch(fresh);
  const page = await paired(fresh, "review");
  const poll = sample("c17-poll");
  const context = ["**All 2 questions**", "1. Which lanes should the evaluation cover? **All lanes**\n2. Which records should the evaluation keep? **Failures only**"].join("\n\n");
  await join(page, [await digested({ ...poll, ask: "Submit these answers?", context, context_format: "markdown", form: { step: 3, steps: 3, review: true },
    options: [{ key: "1", label: "Submit answers", description: null, recommended: false, enabled: true, disabled_reason: null }] })]);
  await openStream(page);
  const row = rowOf(page, POLL);
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(row.getByTestId("row-mark").first()).toHaveText("Review");
  // The row's one button submits, and is filled as the item's own is.
  await expect(row.getByTestId("row-action").first()).toHaveText("Submit answers");
  await expect(row.getByTestId("row-action").first()).toHaveClass(/btn--primary/);
  await open(page, row, "options");
  const item = page.getByTestId("item");
  await expect(item.getByTestId("panel-question")).toHaveText("Submit these answers?");
  await expect(item.getByTestId("panel-step")).toHaveText("Review");
  await expect(item.getByTestId("item-context").locator("li")).toHaveText(["1. Which lanes should the evaluation cover? All lanes", "2. Which records should the evaluation keep? Failures only"]);
  await expect(item.getByTestId("item-context").locator("strong")).toHaveText(["All 2 questions", "All lanes", "Failures only"]);
  const submit = item.getByTestId("option");
  await expect(submit).toHaveCount(1);
  await expect(submit).toHaveText(/Submit answers/);
  await expect(submit).toHaveClass(/btn--primary/);
  await expect(submit).toBeEnabled();
  // The question, then the step and the button, then the answers, each in view.
  const tops = await item.evaluate((root) => ["panel-question", "panel-step", "option", "item-context"]
    .map((id) => Math.round(root.querySelector('[data-testid="' + id + '"]')?.getBoundingClientRect().top ?? -1)));
  expect([tops.every((top) => top >= 0), tops], "the question, the step, the button and the answers, one under another").toEqual([true, [...tops].sort((a, b) => a - b)]);
  expect(await item.evaluate((root) => {
    const scroller = root.querySelector(".item-scroll")?.getBoundingClientRect(), last = root.querySelector('[data-testid="item-context"]')?.getBoundingClientRect();
    return scroller !== undefined && last !== undefined && last.bottom <= scroller.bottom;
  }), "the answers are in view under the button").toBe(true);
  // The session's own submit, once, which hera refused; and nothing of his. The browser's own line for hera's 404 is the test's doing.
  expect(seen.responses("POST", "/answer").map((answer) => answer.status), "the session's one submit of the review, refused").toEqual([404]);
  expect(seen.bodies("POST", "/answer").map((body) => member(body, "choice"))).toEqual(["1"]);
  const refused = guard.console.filter((written) => /status of 404/.test(written)).length;
  expect(refused).toBeLessThanOrEqual(1);
  guard.console.splice(0, guard.console.length, ...guard.console.filter((written) => !/status of 404/.test(written)));
});

// C8.16's previews (John's word of 2026-11-30): a question whose options have previews serves them in its context,
// each a fenced block under its option's number and label, up to 60 lines. On a phone a preview keeps its lines and
// scrolls sideways in itself, so that neither the page nor what scrolls is wider than the window; and however long
// the context is, it scrolls under the panel (J124: the description last), whose options stay on the screen and
// take a press.
test("anOptionsPreviewsScrollInThemselvesAndLeaveTheOptionsInReach", async ({ fresh }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: one column");
  const page = await paired(fresh, "previews");
  await page.setViewportSize({ width: 390, height: 664 });
  const poll = sample("c17-poll");
  const wide = "| id   | title                                                          | owner       | updated          | state     |";
  const preview = (rows: number): string => Array.from({ length: rows }, (_, at) => (at === 0 ? wide : wide.replace("id  ", String(at).padStart(4, "0")))).join("\n");
  const context = ["Layout", "Previews", "**1. Dense table**", "```text\n" + preview(60) + "\n```", "**2. Cards**", "```text\n+--------+\n| a card |\n+--------+\n```"].join("\n\n");
  const plain = (key: string, label: string) => ({ key, label, description: null, recommended: false, enabled: true, disabled_reason: null });
  await join(page, [await digested({ ...poll, ask: "Which layout should the list use?", context, context_format: "markdown",
    options: [plain("1", "Dense table"), plain("2", "Cards")] })]);
  await openStream(page);
  const row = rowOf(page, POLL);
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  await open(page, row, "options");
  const item = page.getByTestId("item");
  await expect(item.getByTestId("item-context").locator("pre")).toHaveCount(2);
  const sizes = await item.evaluate((root) => {
    const scroller = root.querySelector(".item-scroll"), first = root.querySelector('[data-testid="item-context"] pre');
    if (scroller === null || first === null) throw new Error("the item's screen lacks a part");
    const style = getComputedStyle(first), inWindow = (box: DOMRect): boolean => box.top >= 0 && box.bottom <= window.innerHeight && box.left >= 0 && box.right <= window.innerWidth;
    return { page: [document.documentElement.scrollWidth, window.innerWidth], scroller: [scroller.scrollWidth, scroller.clientWidth],
      scrolls: scroller.scrollHeight > scroller.clientHeight, pre: [first.scrollWidth, first.clientWidth], preWithin: first.getBoundingClientRect().right <= window.innerWidth,
      sideways: style.overflowX, lines: style.whiteSpace,
      options: [...root.querySelectorAll('[data-testid="option"]')].map((option) => inWindow(option.getBoundingClientRect())) };
  });
  expect(sizes.page[0], "the page is no wider than the window: " + JSON.stringify(sizes)).toBeLessThanOrEqual(sizes.page[1] ?? 0);
  expect(sizes.scroller[0], "what scrolls is no wider than its box").toBeLessThanOrEqual(sizes.scroller[1] ?? 0);
  expect([sizes.preWithin, (sizes.pre[0] ?? 0) > (sizes.pre[1] ?? 0), sizes.sideways, sizes.lines], "a preview keeps its lines and scrolls in itself").toEqual([true, true, "auto", "pre"]);
  expect([sizes.scrolls, sizes.options], "the context scrolls, and both options stand whole on the screen").toEqual([true, [true, true]]);
  // The context scrolled to its end, the options are where they were, and take a press.
  await item.locator(".item-scroll").evaluate((scroller) => scroller.scrollTo(0, scroller.scrollHeight));
  await expect(item.getByTestId("option").first()).toBeInViewport({ ratio: 1 });
  await expect(item.getByTestId("option").first()).toBeEnabled();
});

// The owner's word of 2026-11-30, as he met it: on a phone an answer is given from an item's screen, the page goes
// on to the next item with the undo strip standing (at his own Next, since the ruling on the pass of 2026-12-01),
// and that next item is a risky poll of two long options. A
// routine poll and, right after it in the stream, a protected one whose options run long; hera's answer to the
// first is the test's own, a hold of thirty seconds, so that the strip stands. The strip stood over the item then,
// in a room at the pane's top; since J95 it stands in the foot band, the pane's last part. Over it the next item's
// question and its header read whole, right under the bar (J124: the title and its metadata first); its panel is
// capped under them, with what scrolls under the panel; and nothing of the question or the header is cut by the
// panel.
test("theNextItemReadsUnderTheUndoStripOnAPhone", async ({ fresh, guard, browserName }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: one column, the strip in the band under the item");
  const page = await paired(fresh, "strip");
  const poll = sample("c17-poll");
  const long = (key: string, label: string, description: string) => ({ key, label, description, recommended: false, enabled: true, disabled_reason: null });
  const ask = "May I diagnose the pager mismatch against unmodified upstream before anything is published?";
  const next = sample("c17-poll", { id: SECOND.id, tag: SECOND.tag, ask, since: "2026-11-07T22:08:09.000Z", risk: { level: "protected", rule: null, context_word: null },
    native: { ...objectOf(poll["native"]), router_id: SECOND.router },
    options: [long("1", "Diagnose and verify", "Compare upstream and candidate under the same environment. Keep the assertion intact; publish only after the full check passes."),
      long("2", "Leave paused", "Keep the staged candidate; do not publish. The session stays where it is until you say otherwise at its terminal.")] });
  await join(page, [await digested(poll), await digested(next)]);
  // hera's answer to the first poll's answer: held, for thirty seconds from now.
  await page.route((url) => url.pathname === "/v1/items/" + POLL + "/answer", (route) => route.fulfill({ status: 202, contentType: "application/json",
    body: JSON.stringify({ hold_id: "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", due_at: new Date(Date.now() + 30_000).toISOString().replace(/\.\d+Z$/, ".000Z"), op: "answer", target: POLL,
      answer_id: null, message_id: null, replayed: false, receipt: null }) }));
  await openStream(page);
  const row = rowOf(page, POLL);
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  // The pass is held to the two polls by the stream's filter, their group, so that the item it comes to is the test's own whatever the fleet asks.
  await page.getByTestId("filter-open").click();
  await page.getByTestId("filter-group").selectOption({ label: "my-sessions" });
  await page.getByTestId("filter-done").click();
  await expect(page.getByTestId("row")).toHaveCount(2);
  await takeSelectReports(guard, browserName, 1);
  await open(page, row, "options");
  const item = page.getByTestId("item");
  await page.waitForTimeout(HAND_MS);
  await item.locator('[data-testid="option"][data-key="2"]').tap();
  await expect(page.getByTestId("strip-undo")).toBeVisible({ timeout: ACT_WAIT_MS });
  // The screen goes on at the tap (J104), to the other poll, while the strip stands.
  await expect(item).toHaveAttribute("data-item", SECOND.id, { timeout: ACT_WAIT_MS });
  await expect(item.getByTestId("panel-question")).toHaveText(ask);
  const rem = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
  const read = await item.evaluate((root) => {
    const part = (id: string): DOMRect => {
      const found = root.querySelector(id);
      if (found === null) throw new Error("the item's screen lacks " + id);
      return found.getBoundingClientRect();
    };
    const scroller = part(".item-scroll"), head = part('[data-testid="item-header"]'), asked = part('[data-testid="panel-question"]'), strip = part('[data-testid="strip"]');
    const panel = part(":scope > .panel"), band = part(":scope > .foot-band"), bar = part(":scope > .bar");
    return { scroller: scroller.height, inOrder: bar.bottom <= asked.top + 1 && asked.bottom <= head.top + 1 && head.bottom <= panel.top + 1 && Math.abs(panel.bottom - scroller.top) <= 1,
      stripInBand: strip.top >= scroller.bottom - 1 && strip.top >= band.top - 1 && strip.bottom <= band.bottom + 1, headWhole: head.top >= bar.bottom - 1 && head.bottom <= panel.top + 1 && head.height > 0,
      askWhole: asked.top >= bar.bottom - 1 && asked.bottom <= panel.top + 1 && asked.height > 0 };
  });
  expect(read.scroller, "what scrolls keeps seven rems under the panel: " + JSON.stringify(read)).toBeGreaterThanOrEqual(7 * rem - 1);
  expect([read.inOrder, read.stripInBand, read.headWhole, read.askWhole], "the question and the header read whole over the panel, what scrolls under it, the strip in the band: " + JSON.stringify(read)).toEqual([true, true, true, true]);
});

test("anUnreachableHostsItemsGatherAndTakeNoAnswer", async ({ fresh }) => {
  const page = await paired(fresh, "clio");
  const down = { host: "clio", since: new Date(Date.now() - DOWN_FOR_MS).toISOString() };
  await join(page, [await digested(sample("clio-menu")), await digested(sample("clio-notice"))], down);
  // The stream's first frames are hera's own counts and health, which would take the place of the sync's: its
  // opening waits, unanswered, and the page stands on what its sync brought.
  await page.route(STREAMS, () => undefined);
  page.setDefaultTimeout(ACT_WAIT_MS);
  await paced(page);
  await page.goto("/stream");
  const groups = page.locator('[data-testid="group"][data-host="clio"]'), menu = rowOf(page, CLIO_MENU);

  // One group in each run, shut, each naming the host, since when, and its one item; and the heading counts both.
  await expect(groups).toHaveCount(2, { timeout: LIVE_WAIT_MS });
  for (const group of await groups.all()) {
    await expect(group).toHaveText(/^clio unreachable since \d\d:\d\d \u00B7 1 item$/);
    await expect(group).toHaveAttribute("aria-expanded", "false");
  }
  // The title counts the items the Inbox lists, clio's two among them, and names the host with its two (J126, John's word of 2026-12-03): both counted
  // from the rows, where until that day they were the gateway's counts.
  await expect(page.getByTestId("stream-title")).toHaveText(/^Inbox \d+ \u00B7 2 on clio$/);
  await expect(menu).toHaveCount(0);
  await expect(rowOf(page, CLIO_NOTICE)).toHaveCount(0);

  // Opened, the blocking run's group shows its row, whose answering edge offers Open alone: no answer, though the
  // question is a routine poll of two options. Mark read is the other edge's, and answers nothing; and since J253 it is
  // the one button at the row's end, where Open stood before it, the row's own control opening it.
  await groups.first().click();
  await expect(groups.first()).toHaveAttribute("aria-expanded", "true");
  await expect(menu).toBeVisible();
  await expect(menu.getByTestId("row-title")).toHaveText("clio-research");
  await expect(answersOf(menu)).toHaveCount(0);
  expect(await actionsOf(menu)).toEqual(["read", "flag"]);
});

// The item's own screen, of an item on a host hera cannot reach (the audit of 2026-12-04). Its row offers Open alone,
// and the screen it opens drew the question's answers live all the same, each of which hera refuses with
// `{host} unreachable: answer when it is back.` The bar says that line in the answers' place now, and offers no
// answer: no option and no escape is there for a press, a test or a key. The answers' room is kept under the line
// (AnswerBar.tsx, AnswersRoom), so that nothing of the screen moves when the host is back and they come: here
// hera's own health, which names no host out of reach, comes once the page's stream is let open. The panel, the
// bar, the place of the first answer and what scrolls under the panel have the same boxes in every frame from
// before that until the answers can be pressed. And they come by another hand, where a pointer may rest, so they
// wait the rest time, 600 ms (REST_MS of src/core/stream/stillness.ts), as the list holds a row that another hand
// brought: at the frame they are first drawn, what stands where the first answer came takes no press, and it takes
// one only some 600 ms later. A mouse rests there throughout, in the desktop projects.
test("anUnreachableHostsItemSaysHerasLineForItsAnswersWhichComeStillAndWaitWhenTheHostIsBack", async ({ fresh }, info) => {
  const REST_MS = 600;
  const seen = watch(fresh);
  const page = await paired(fresh, "away");
  const down = { host: "clio", since: new Date(Date.now() - DOWN_FOR_MS).toISOString() };
  await join(page, [await digested(sample("clio-menu"))], down);
  // The stream's openings wait, unanswered, until the test lets them go on: the page stands on what its sync brought meanwhile.
  const waiting: Route[] = [];
  let held = true;
  await page.route(STREAMS, async (route) => {
    if (held) waiting.push(route);
    else await route.continue();
  });
  page.setDefaultTimeout(ACT_WAIT_MS);
  await paced(page);
  await page.goto("/stream");
  const group = page.locator('[data-testid="group"][data-host="clio"]').first(), item = page.getByTestId("item"), options = page.getByTestId("option");
  await expect(group).toBeVisible({ timeout: LIVE_WAIT_MS });
  await group.click();
  await open(page, rowOf(page, CLIO_MENU), "unreachable");

  // hera's line, in the answers' place; and no answer, no escape and no confirming control, for a press or for a key.
  const line = item.getByTestId("bar-line");
  await expect(line).toHaveText("clio unreachable: answer when it is back.");
  await expect(line).toBeVisible();
  await expect(options).toHaveCount(0);
  await expect(item.locator('[data-testid^="escape-"], [data-testid="more-options"], [data-testid="bar-confirm"]')).toHaveCount(0);
  await expect(item.locator('[data-testid="bar"] button:visible'), "the controls of the bar that are shown").toHaveCount(0);
  // The first answer's place: its box is laid out, and nothing of it is shown or reached there.
  const place = await item.locator('[data-testid="bar"] .panel-options button').first().evaluate((one) => {
    const box = one.getBoundingClientRect(), x = box.left + box.width / 2, y = box.top + box.height / 2, hit = document.elementFromPoint(x, y);
    return { x, y, width: box.width, height: box.height, shown: getComputedStyle(one).visibility, reached: one.contains(hit), disabled: (one as HTMLButtonElement).disabled };
  });
  expect([place.width > 40, place.height > 20, place.shown, place.reached, place.disabled], "the first answer's room: " + JSON.stringify(place)).toEqual([true, true, "hidden", false, true]);
  // A press there, and with a keyboard the first option's digit and Return, send nothing.
  if (info.project.name.endsWith("-phone")) await page.touchscreen.tap(place.x, place.y);
  else {
    await page.mouse.click(place.x, place.y);
    await page.waitForTimeout(HAND_MS);
    await page.keyboard.press("1");
    await page.keyboard.press("Enter");
  }
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(itemWrites(seen), "what a press and the keys wrote to the item while its host is away").toEqual([]);
  await expect(item).toHaveAttribute("data-item", CLIO_MENU);
  await expect(item).toHaveAttribute("data-bar", "unreachable");

  // In the page: at every frame from now on, the boxes of the panel, of its bar, of the first answer's place and of what scrolls; the bar that
  // stands; and what a press at the first answer's place would reach. A mouse rests at that place, where it pressed.
  await page.evaluate(([x, y]) => {
    const boxes = (): string => ['[data-testid="item"] [data-testid="panel"]', '[data-testid="item"] [data-testid="bar"]', '[data-testid="item"] [data-testid="bar"] .panel-options button',
      '[data-testid="item"] .item-scroll', '[data-testid="item"] [data-testid="item-top"]'].map((part) => {
      const box = document.querySelector(part)?.getBoundingClientRect();
      return box === undefined ? "none" : [box.left, box.top, box.width, box.height].map((n) => Math.round(n * 2) / 2).join(",");
    }).join(" | ");
    const first = boxes();
    const kept = { frames: 0, first, changed: [] as string[], came: null as number | null, atComing: "", live: null as number | null, on: true };
    Reflect.set(window, "__awayWatch", kept);
    const tick = (): void => {
      if (!kept.on) return;
      kept.frames += 1;
      const now = boxes();
      if (now !== first && !kept.changed.includes(now)) kept.changed.push(now);
      const answers = document.querySelector('[data-testid="item"]')?.getAttribute("data-bar") === "options";
      const hit = document.elementFromPoint(Number(x), Number(y))?.closest("button") ?? null;
      const takes = hit !== null && hit.getAttribute("data-testid") === "option" && !hit.disabled;
      if (answers && kept.came === null) {
        kept.came = performance.now();
        kept.atComing = hit === null ? "no control" : (hit.getAttribute("data-testid") ?? "a button") + (hit.disabled ? " disabled" : " takes a press");
      }
      if (answers && takes && kept.live === null) kept.live = performance.now();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, [place.x, place.y] as const);
  // hera is heard: her health names no host out of reach, and the answers come.
  held = false;
  for (const route of waiting) await route.continue();
  await expect(item).toHaveAttribute("data-bar", "options", { timeout: LIVE_WAIT_MS });
  await expect(options.first()).toBeEnabled({ timeout: ACT_WAIT_MS });
  await page.waitForTimeout(500);
  const watched = await page.evaluate(() => {
    const kept = Reflect.get(window, "__awayWatch") as { frames: number; first: string; changed: string[]; came: number | null; atComing: string; live: number | null; on: boolean };
    kept.on = false;
    return kept;
  });
  expect(watched.frames, "the frames read").toBeGreaterThan(30);
  expect(watched.changed, "the boxes of the panel, its bar, the first answer's place, what scrolls and the item's head that any frame drew otherwise than " + watched.first).toEqual([]);
  // The answers came where the room was, the first of them at the place that was read; it took no press at the frame it came, and took one only after the rest time.
  expect(watched.atComing, "what stood at the first answer's place in the first frame that drew the answers").toBe("option disabled");
  expect((watched.live ?? 0) - (watched.came ?? 0), "ms from the answers' coming until the first of them takes a press").toBeGreaterThanOrEqual(REST_MS - 50);
  await expect(options).toHaveCount(2);
  await expect(line).toHaveCount(0);
  await expect(item).toHaveAttribute("data-item", CLIO_MENU);
  expect(itemWrites(seen), "nothing was written to an item that hera does not hold").toEqual([]);
});

// hera's part in an answer to a joined item, which no store of hers holds: a 202 for each, under a hold that is due in 20 s, so
// that its Undo stands while a test looks; and her word for that Undo. The answers the page posted, each with its `target`.
const HOLD = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5";
const LONG_HOLD_MS = 20_000;
async function takesAnswers(page: Page): Promise<Record<string, unknown>[]> {
  const given: Record<string, unknown>[] = [];
  await page.route((url) => url.pathname.endsWith("/answer"), async (route) => {
    const target = decodeURIComponent(new URL(route.request().url()).pathname).split("/")[3] ?? "";
    const body = objectOf(JSON.parse(route.request().postData() ?? "{}"));
    given.push({ ...body, target });
    await route.fulfill({ status: 202, contentType: "application/json", body: JSON.stringify({ hold_id: HOLD + String(given.length), due_at: new Date(Date.now() + LONG_HOLD_MS).toISOString(),
      op: "answer", target, answer_id: body["answer_id"], message_id: null, replayed: false, receipt: null }) });
  });
  await page.route((url) => url.pathname.startsWith("/v1/holds/"), (route) => route.fulfill({ status: 200, contentType: "application/json",
    body: JSON.stringify({ hold_id: new URL(route.request().url()).pathname.split("/").at(-1), state: "cancelled", op: "answer", target: given.at(-1)?.["target"] }) }));
  return given;
}

// CC-236. He answers one question and then the next within seconds; hera refuses the first, whose question was answered at
// its terminal meanwhile, and closes it, while the second's Undo has the strip. The question has no row to say her line on,
// and until CC-236 it was said nowhere. It waits behind that Undo and is said once the strip is free, after the answer's
// words and its session's title, with no control, its item being closed. Her word comes by the sync that follows the end of
// the page's stream, which the test ends as a closed connection does.
test("aRefusalThatClosedItsQuestionIsSaidOnceANewerAnswersUndoHasLetTheStripGo", async ({ fresh, guard }) => {
  const changed = "That question changed or was answered locally. No input sent.";
  await streamsCanBeEnded(fresh);
  const page = await paired(fresh, "behind-undo");
  const first = sample("c17-poll"), second = sample("c17-poll", { id: SECOND.id, tag: SECOND.tag, native: { ...objectOf(first["native"]), router_id: SECOND.router } });
  const endFirst = await join(page, [await digested(first), await digested(second)]);
  const given = await takesAnswers(page);
  await openStream(page);
  await expect(rowOf(page, SECOND.id)).toBeVisible({ timeout: ROW_WAIT_MS });
  await page.waitForTimeout(HAND_MS);
  await rowButton(rowOf(page, POLL), "answer:1").click();
  await expect(rowOf(page, POLL)).toHaveCount(0);
  await page.waitForTimeout(HAND_MS);
  await rowButton(rowOf(page, SECOND.id), "answer:2").click();
  await expect.poll(() => given.map((body) => [body["target"], body["choice"]])).toEqual([[POLL, "1"], [SECOND.id, "2"]]);
  const undo = page.getByTestId("strip-undo");
  await expect(undo).toBeVisible();
  const newer = String(await page.getByTestId("strip-line").textContent());
  expect(newer).toMatch(/^Answered /);
  // hera's word: the first question closed, its answer refused.
  const at = new Date().toISOString();
  await endFirst();
  await join(page, [await digested({ ...first, rev: Number(first["rev"]) + 1, stream: null, state: "refused", reason: { code: "refused", text: "Refused", at },
    answer: { answer_id: given[0]?.["answer_id"], by: "app", device_id: "000000000000", via: null, path: "screen", choice: "1", choices: null, condition: null, text: null,
      given_at: given[0]?.["given_at"], hold_id: null, due_at: null, receipt: { state: "refused", code: "changed", text: changed, at }, decision: null } })]);
  const synced = page.waitForResponse((response) => new URL(response.url()).pathname === "/v1/sync");
  await endTheStream(page);
  await synced;
  await expect(page.getByTestId("freshness")).toHaveAttribute("data-state", "live", { timeout: LIVE_WAIT_MS });
  await expect(undo, "the second answer's Undo keeps the strip").toBeVisible();
  await expect(page.getByTestId("strip-line")).toHaveText(newer);
  await undo.click();
  await expect(page.getByTestId("strip-line")).toHaveText("File (2) only \u00B7 ares-pipeline \u00B7 " + changed);
  await expect(page.getByTestId("strip-open"), "its item is closed: nothing to open").toHaveCount(0);
  await expect(rowOf(page, SECOND.id), "the answer he undid is his to give again").toBeVisible();
  await expect(rowOf(page, POLL)).toHaveCount(0);
  expect(guard.violations).toEqual([]);
});

// CC-236. The bridge's editor, of a question that takes several of its options and a note, keeps what he entered: through a step to another
// item and back, and through the Undo of its Send, which brings the question back. Until CC-236 it began blank each time.
// Clear is his own way to empty it.
test("theBridgesEditorKeepsWhatHeEnteredThroughAStepAwayAndTheUndoOfItsSend", async ({ fresh, guard }) => {
  const page = await paired(fresh, "editor-keeps");
  const none = { allowMultiple: false, allowFreeform: false, allowComment: false, allowSkip: false };
  const several = sample("c17-poll", { options: [], direct: { v: 1, opening: "a".repeat(64), textLimit: 4000, commentLimit: 500,
    spec: { owner: "ask_user", questions: [{ question: "Pick a sample", options: [{ title: "Alpha" }, { title: "Beta" }], ...none, allowMultiple: true, allowComment: true }] } } });
  await join(page, [await digested(several)]);
  const given = await takesAnswers(page);
  await openStream(page);
  await open(page, rowOf(page, POLL), "options");
  const here = page.locator('[data-testid="item"][data-item="' + POLL + '"]'), editor = here.getByTestId("direct-questions"), beta = editor.getByRole("button", { name: "Beta" });
  const field = editor.locator("textarea"), send = editor.getByTestId("send-direct"), words = "As I said in the plan";
  const stands = async (when: string): Promise<void> => {
    await expect(beta, when).toHaveAttribute("aria-pressed", "true");
    await expect(field, when).toHaveValue(words);
    await expect(send, when).toBeEnabled();
  };
  await beta.click();
  await field.fill(words);
  await stands("as he entered it");
  await page.getByTestId("item-prev").click();
  await expect(here).toHaveCount(0);
  await page.getByTestId("item-next").click();
  await stands("after a step to the item before it and back");
  await send.click();
  await expect(here, "the screen went on at the press").toHaveCount(0);
  await expect.poll(() => given.map((body) => objectOf(body["form"])["answers"])).toEqual([[{ choices: ["2"], comment: words }]]);
  await page.getByTestId("strip-undo").click();
  await stands("after the Undo of its Send");
  await editor.getByRole("button", { name: "Clear answers" }).click();
  await expect(beta).toHaveAttribute("aria-pressed", "false");
  await expect(field, "a note goes with its choice").toHaveCount(0);
  await expect(send).toBeDisabled();
  expect(guard.violations).toEqual([]);
});

// CC-236 (John's choice of 2026-12-22, "Return sends everywhere"). Return in the box of `Submit custom response` sends his words on a protected question
// too, as every question is that speaks of a push, a merge or a delete, and so does the send key: no risk holds either back, as none holds back Return in
// the Reply's sheet. Each sends his words once, under the hold with its Undo, which brings the question back; and the phone's key says Send.
test("returnAndTheSendKeySendTheBoxOfAProtectedQuestion", async ({ fresh, guard }) => {
  const page = await paired(fresh, "box-protected");
  const asked = sample("c17-poll", { ask: "Which branch may I push to main?", risk: { level: "protected", rule: "push", context_word: null }, options: plainOptions(2),
    direct: { v: 1, opening: "b".repeat(64), textLimit: 4000, commentLimit: 500, spec: { owner: "ask_user", questions: [{ question: "Which branch may I push to main?",
      options: [{ title: "Lane 1" }, { title: "Lane 2" }], allowMultiple: false, allowFreeform: true, allowComment: false, allowSkip: false }] } } });
  await join(page, [await digested(asked)]);
  const given = await takesAnswers(page);
  await openStream(page);
  await open(page, rowOf(page, POLL), "options");
  const here = page.locator('[data-testid="item"][data-item="' + POLL + '"]'), field = here.getByTestId("direct-text").locator("textarea");
  const cases = [["Enter", "Neither: wait for my word"], ["ControlOrMeta+Enter", "Only the release branch"]] as const;
  for (const [index, [key, words]] of cases.entries()) {
    await expect(here).toHaveCount(1);
    await page.waitForTimeout(HAND_MS);
    await here.getByTestId("custom-response").click();
    await expect(field).toBeFocused();
    await expect(field).toHaveAttribute("enterkeyhint", "send");
    await field.fill(words);
    await page.keyboard.press(key);
    await expect.poll(() => given.map((body) => objectOf(body["form"])["answers"]), key).toEqual(cases.slice(0, index + 1).map(([, said]) => [{ text: said }]));
    await expect(here, "the screen went on at the press").toHaveCount(0);
    await page.getByTestId("strip-undo").click();
    // The question is back, and the box with his words is there at its press: the next words take their place.
  }
  await expect(here).toHaveCount(1);
  expect(given).toHaveLength(2);
  expect(guard.violations).toEqual([]);
});

// An answer that settled uncertain or not applied, on an item that is in the stream still (the audit of 2026-12-04).
// Its screen's bar was the one line, hera's reason, with no control: nothing told him what he could do about it.
// Under the line it now has the two things he can do, for an item a session asks: that session's Terminal view,
// which is pushed over the item and leads back to it; and Chat with the session, the item's menu's own act, which
// asks hera for that session's chat. The item is the sample poll, joined as hera would serve it uncertain; hera
// holds neither it nor its session, so the chat she is asked for is refused, 422, and what the test holds is the
// asking: the browser's own line for that answer is taken out of the guard.
test("anAnswerThatSettledUncertainOffersTheSessionsTerminalViewAndChatWithTheSession", async ({ fresh, guard }) => {
  const seen = watch(fresh);
  const page = await paired(fresh, "unsure");
  const reason = "Uncertain: check the session";
  const unsure = sample("c17-poll", { state: "uncertain", reason: { code: "uncertain", text: reason, at: new Date(Date.now() - 60_000).toISOString() } });
  const asking = String(objectOf(unsure["asker"])["session_id"]);
  await join(page, [await digested(unsure)]);
  await openStream(page);
  await open(page, rowOf(page, POLL), "settled");
  const item = page.getByTestId("item"), bar = item.getByTestId("bar"), view = bar.getByTestId("bar-pane"), chat = bar.getByTestId("bar-session-chat");
  await expect(bar.getByTestId("bar-line")).toHaveText(reason);
  await expect(page.getByTestId("option")).toHaveCount(0);
  await expect(view).toHaveText("Terminal view");
  await expect(chat).toHaveText("Chat with the session");
  // The two are the bar's only controls, each shown and, the screen's settle time over, live.
  await expect(chat).toBeEnabled();
  expect(await bar.locator("button").evaluateAll((all) => all.map((one) => [one.getAttribute("data-testid"), (one as HTMLButtonElement).disabled])))
    .toEqual([["bar-pane", false], ["bar-session-chat", false]]);

  // Terminal view: the session's, pushed over the item; its way back returns to the item, whose bar stands as it was.
  await view.click();
  const pane = page.getByTestId("pane");
  await expect(pane).toBeVisible();
  await expect(pane).toHaveAttribute("data-session", asking);
  await page.getByTestId("pane-back").click();
  await expect(pane).toHaveCount(0);
  await expect(item).toHaveAttribute("data-item", POLL);
  await expect(item).toHaveAttribute("data-bar", "settled");

  // Chat with the session: hera is asked for the chat of the session that asks the item, once, and nothing is written to the item.
  await page.waitForTimeout(HAND_MS);
  await chat.click();
  await expect.poll(() => seen.bodies("POST", "/v1/chats").map((body) => member(body, "session")), { message: "the sessions whose chat hera was asked for", timeout: ACT_WAIT_MS })
    .toEqual([asking]);
  await expect.poll(() => seen.responses("POST", "/v1/chats").map((answer) => answer.status), { message: "hera's answer to the asking, of a session she does not hold", timeout: ACT_WAIT_MS })
    .toEqual([422]);
  await expect.poll(() => guard.console, "the browser's line for hera's 422").toContain(UNPROCESSABLE_LINE);
  expect(takeLines(guard, UNPROCESSABLE_LINE)).toBe(1);
  expect(itemWrites(seen), "nothing was written to the item").toEqual([]);
  await expect(item).toHaveAttribute("data-item", POLL);
});

// The hard rule, for an unreachable host's group (John, 2026-12-03: "If there is a button under my cursor, there
// should never, ever, be any way in which the content under that cursor can change without me explicitly changing
// it"). Until that day's last change the group left its place by itself when its host was found again, and every
// row under it came up by a row, and by one more for each row it stood open with. It stands now as it was drawn, a
// group of what was (src/core/stream/stable.ts): the line it had, still his to open and shut, the row inside it a
// row of what was, and over its end the line that says what became of it; and the items it held, which wait again,
// are rows of their own at the list's end. Here hera's own health, which names no host out of reach, comes once the
// page's stream is let open: no group and no row has another box in any frame, and none reads otherwise.
//
// Since J147 (John, 2026-12-04: the list keeps itself, with no Refresh) a group of what was leaves by itself, whole,
// by the rule of a row of what was (StreamScreen.tsx, `sweep`): it stands while a pointer rests on it or under it,
// and goes when none does. The mouse rests here on the first group's line, where his press opened it: that group
// stands as it was, with its row; the second, under the mouse, is gone at once, in no frame a group of what was;
// nothing at or over the mouse has another box in any frame. And when the mouse leaves the list the first goes too.
test("aGroupWhoseHostIsFoundAgainStandsUnderAMouseAtRestAndGoesWholeWhenTheMouseLeavesTheList", async ({ fresh }) => {
  const page = await paired(fresh, "clio");
  const down = { host: "clio", since: new Date(Date.now() - DOWN_FOR_MS).toISOString() };
  await join(page, [await digested(sample("clio-menu")), await digested(sample("clio-notice"))], down);
  // The stream's openings wait, unanswered, until the test lets them go on: the page stands on what its sync brought meanwhile.
  const waiting: Route[] = [];
  let held = true;
  await page.route(STREAMS, async (route) => {
    if (held) waiting.push(route);
    else await route.continue();
  });
  page.setDefaultTimeout(ACT_WAIT_MS);
  await paced(page);
  await page.goto("/stream");
  const groups = page.locator('[data-testid="group"][data-host="clio"]');
  await expect(groups).toHaveCount(2, { timeout: LIVE_WAIT_MS });
  // The first group is opened, his own press: its one row stands inside it.
  await groups.first().click();
  await expect(rowOf(page, CLIO_MENU)).toBeVisible();
  await page.waitForTimeout(1_000);
  // In the page: at every frame from now on, the box and the words of each group's control and of each row, by its place in the list; what
  // any of those that stood at the first frame has otherwise in a later one is kept, and so is the count of frames.
  await page.evaluate(() => {
    const read = (): string[] => [...document.querySelectorAll('[data-testid="stream"] [data-testid="group"], [data-testid="stream"] [data-testid="row"]')].map((one) => {
      const box = one.getBoundingClientRect(), line = one.getAttribute("data-testid") === "group" ? one.textContent ?? "" : one.querySelector('[data-testid="row-title"]')?.textContent ?? "";
      return [one.getAttribute("data-testid"), Math.round(box.top), Math.round(box.height), line.trim()].join(" | ");
    });
    const first = read(), seen = { frames: 0, first, changed: [] as string[], places: [] as number[], was: 0, on: true };
    Reflect.set(window, "__groupWatch", seen);
    const tick = (): void => {
      if (!seen.on) return;
      seen.frames += 1;
      const now = read();
      seen.was = Math.max(seen.was, document.querySelectorAll('[data-testid="stream"] .stream-group[data-was="true"]').length);
      first.forEach((was, place) => {
        if (now[place] === was || seen.changed.includes(was + " -> " + String(now[place]))) return;
        seen.changed.push(was + " -> " + String(now[place]));
        seen.places.push(place);
      });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  // hera is heard: her health names no host out of reach.
  held = false;
  for (const route of waiting) await route.continue();
  const stale = page.getByTestId("group-stale");
  await expect(stale).toHaveCount(1, { timeout: LIVE_WAIT_MS });
  await page.waitForTimeout(2_000);
  const seen = await page.evaluate(() => {
    const kept = Reflect.get(window, "__groupWatch") as { frames: number; first: string[]; changed: string[]; places: number[]; was: number; on: boolean };
    kept.on = false;
    return kept;
  });
  expect(seen.frames, "the frames read").toBeGreaterThan(30);
  const stood = seen.first.flatMap((one, place) => (one.startsWith("group") ? [place] : []));
  expect(stood.length, "the groups that stood").toBe(2);
  // The second group went, and what stood after it came up: nothing before its place, the first group and its row among that, changed in any frame.
  expect(seen.places.filter((place) => place < (stood[1] ?? 0)), "the places before the second group's where a group or a row changed, of " + JSON.stringify(seen.changed)).toEqual([]);
  expect(seen.was, "the most groups of what was that any frame drew").toBe(1);
  // The group under the mouse says what became of it, and is still the control it was, open as he had it.
  await expect(stale).toHaveText(["Changed: see the end"]);
  await expect(page.locator('.stream-group[data-was="true"]')).toHaveCount(1);
  expect(await groups.evaluateAll((all) => all.map((one) => one.getAttribute("aria-expanded")))).toEqual(["true"]);
  // The row inside the open one is a row of what was, with nothing to press; and the item is a row of its own, after every row that stood.
  const inside = page.locator('.stream-group[data-was="true"] [data-testid="row"]');
  await expect(inside).toHaveCount(1);
  await expect(inside).toHaveAttribute("data-was", CLIO_MENU);
  expect(await inside.locator("button, input").evaluateAll((all) => all.map((one) => (one as HTMLButtonElement).disabled)), "each control of the row inside the group").not.toContain(false);
  await expect(rowOf(page, CLIO_MENU)).toHaveCount(1);
  const order = await page.locator('[data-testid="stream"] [data-testid="group"], [data-testid="stream"] [data-testid="row"]')
    .evaluateAll((all) => all.map((one) => one.getAttribute("data-item") ?? one.getAttribute("data-testid") ?? ""));
  expect(order.slice(-2).sort(), "what came, after everything that stands").toEqual([CLIO_MENU, CLIO_NOTICE].sort());
  // His press shuts the group of what was, and opens it again: it is his to change, and stands under the mouse that pressed.
  await groups.first().click();
  await expect(groups.first()).toHaveAttribute("aria-expanded", "false");
  await expect(inside).toHaveCount(0);
  await groups.first().click();
  await expect(inside).toHaveCount(1);
  await page.waitForTimeout(1_000);
  await expect(page.locator('.stream-group[data-was="true"]')).toHaveCount(1);
  // The mouse leaves the list: the group of what was goes whole, its row with it, and the items' own rows stand.
  await leaveTheList(page);
  await expect(page.locator('.stream-group[data-was="true"]'), "the group of what was, the mouse off the list").toHaveCount(0, { timeout: 2_000 });
  await expect(page.locator('[data-testid="stream"] [data-testid="row"][data-was]')).toHaveCount(0);
  await expect(rowOf(page, CLIO_MENU)).toHaveCount(1);
  await expect(rowOf(page, CLIO_NOTICE)).toHaveCount(1);
});

// The same rule inside a group that still is one (src/core/stream/stable.ts, `#inside`): the unreachable host holds
// two questions, the group stands open, and hera's next sync says that one of them was answered at its terminal.
// Until 2026-12-03 its row left the group, and the row under it, in the group and after it, came up by a row. It
// stands where it stood now, a row of what was with nothing to press; the group counts the one that still waits,
// and no row has another box in any frame. The page's stream is held throughout, and let fail once, so that the
// page syncs again on what the test joins.
//
// Since J147 such a row leaves by itself, by the rule of a row of what was at the list's own level: it stands over a
// pointer that rests under it, and goes when none does. The mouse rests here on the row under it, inside the group;
// and when the mouse moves up onto the group's line the row of what was goes, and the row that waits comes up.
test("anItemAnotherHandTakesStandsInsideItsOpenGroupOverAMouseAtRestAndGoesWhenTheMouseMovesAboveIt", async ({ fresh, guard }) => {
  const page = await paired(fresh, "inside");
  const down = { host: "clio", since: new Date(Date.now() - DOWN_FOR_MS).toISOString() };
  const menu = sample("clio-menu");
  const other: Record<string, unknown> = { ...menu, id: SECOND.id, tag: SECOND.tag, native: { ...objectOf(menu["native"]), router_id: SECOND.router } };
  // The one that hera takes is joined first, and then last: its later word comes under a seq above the one the page holds it at.
  const endFirst = await join(page, [await digested(other), await digested(menu)], down);
  // The stream's openings wait, unanswered: the page stands on what its syncs bring.
  const waiting: Route[] = [];
  await page.route(STREAMS, (route) => { waiting.push(route); });
  page.setDefaultTimeout(ACT_WAIT_MS);
  await paced(page);
  await page.goto("/stream");
  const group = page.locator('[data-testid="group"][data-host="clio"]').first();
  await expect(group).toHaveText(/^clio unreachable since \d\d:\d\d \u00B7 2 items$/, { timeout: LIVE_WAIT_MS });
  await group.click();
  const inside = page.locator('.stream-group [data-testid="row"]');
  await expect(inside).toHaveCount(2);
  const [first = "", second = ""] = await inside.evaluateAll((all) => all.map((one) => one.getAttribute("data-item") ?? ""));
  expect([first, second], "the two rows inside the group, the one that hera takes over the other").toEqual([SECOND.id, CLIO_MENU]);
  // The mouse rests on the row that waits, under the one hera takes.
  const under = await inside.nth(1).boundingBox();
  if (under === null) throw new Error("the second row inside the group has no box");
  await page.mouse.move(under.x + ROW_START.x, under.y + ROW_START.y);
  await page.waitForTimeout(1_000);
  // In the page: at every frame from now on, the box of each group's control and the box and the title of each row, by its place.
  await page.evaluate(() => {
    const read = (): string[] => [...document.querySelectorAll('[data-testid="stream"] [data-testid="group"], [data-testid="stream"] [data-testid="row"]')].map((one) => {
      const box = one.getBoundingClientRect();
      return [one.getAttribute("data-testid"), Math.round(box.top), Math.round(box.height), one.querySelector('[data-testid="row-title"]')?.textContent ?? ""].join(" | ");
    });
    const first = read(), seen = { frames: 0, first, changed: [] as string[], on: true };
    Reflect.set(window, "__insideWatch", seen);
    const tick = (): void => {
      if (!seen.on) return;
      seen.frames += 1;
      const now = read();
      first.forEach((was, place) => { if (now[place] !== was && !seen.changed.includes(was + " -> " + String(now[place]))) seen.changed.push(was + " -> " + String(now[place])); });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  // hera's next word: the first of the two was answered at its terminal. The stream's opening fails, and the page syncs again.
  await endFirst();
  const at = new Date().toISOString();
  await join(page, [
    await digested(menu),
    await digested({ ...other, rev: Number(other["rev"]) + 1, stream: null, state: "answered", reason: { code: "answered_in_pane", text: "Answered at the terminal", at } }),
  ], down);
  for (const route of waiting.splice(0)) await route.abort("connectionreset");
  const was = page.locator('.stream-group [data-testid="row"][data-was="' + first + '"]');
  await expect(was, "the row of what was, inside the group").toHaveCount(1, { timeout: LIVE_WAIT_MS });
  await page.waitForTimeout(2_000);
  const seen = await page.evaluate(() => {
    const kept = Reflect.get(window, "__insideWatch") as { frames: number; first: string[]; changed: string[]; on: boolean };
    kept.on = false;
    return kept;
  });
  expect(seen.frames, "the frames read").toBeGreaterThan(30);
  expect(seen.changed, "what changed of a group's or a row's box, or of a row's title, in any frame").toEqual([]);
  // The row says what became of its item and takes no press; the other is its item's still; the group counts the one that waits.
  await expect(was.getByTestId("row-stale")).toHaveText("No longer waiting");
  expect(await was.locator("button, input").evaluateAll((all) => all.map((one) => (one as HTMLButtonElement).disabled)), "each control of the row of what was").not.toContain(false);
  expect(await inside.evaluateAll((all) => all.map((one) => one.getAttribute("data-item") ?? "was " + (one.getAttribute("data-was") ?? "")))).toEqual(["was " + first, second]);
  await expect(group).toHaveText(/^clio unreachable since \d\d:\d\d \u00B7 1 item$/);
  await expect(page.locator('.stream-group[data-was="true"]')).toHaveCount(0);
  // The mouse moves up onto the group's line: the row of what was, under it now, goes, and the row that waits stands where that one stood.
  const stood = await was.boundingBox();
  await group.hover();
  await expect(was, "the row of what was, the mouse above it").toHaveCount(0, { timeout: 2_000 });
  expect(await inside.evaluateAll((all) => all.map((one) => one.getAttribute("data-item") ?? "was " + (one.getAttribute("data-was") ?? "")))).toEqual([second]);
  expect((await inside.first().boundingBox())?.y, "where the row that waits stands, once the row over it went").toBe(stood?.y);
  await expect(group).toHaveText(/^clio unreachable since \d\d:\d\d \u00B7 1 item$/);
  // The engine's own lines for the stream's opening that the test failed.
  takeCutLines(guard);
});

test("anItemResolvedWhileReadKeepsItsTextUnderItsReason", async ({ page, profile }) => {
  test.setTimeout(PANE_TEST_MS);
  openForm("dev-menu");
  const seen = watch(profile.context);
  await openStream(page);
  const item = page.getByTestId("item"), asked = page.getByTestId("panel-question");
  const id = await openItem(page, "dev-menu");
  await expect(asked).toHaveText(MENU_QUESTION);

  // The question is answered in its pane while its item is on screen: hera finds it so by itself, by its read of
  // the session or by the loop's next pass, and gives the reason of whichever saw the pane first.
  paneKeys("dev-menu", ["2", "Enter"]);
  await expect(item).toHaveAttribute("data-bar", "resolved", { timeout: ROW_WAIT_MS });
  await expect(item).toHaveAttribute("data-item", id);
  await expect(page.getByTestId("bar-line")).toHaveText(/^(?:Answered at the terminal|Question gone)/);
  // The question still shows, its options as they stood and none of them taking a tap (his word of 2026-12-03), and Next goes on.
  await expect(asked).toHaveText(MENU_QUESTION);
  await optionsStandInert(page);
  // An item that closed by another hand while he read it keeps its screen, and its bar's own Next goes on (J104).
  await page.getByTestId("bar-next").click();
  await expect(page.locator('[data-testid="item"][data-item="' + id + '"]')).toHaveCount(0);
  expect(itemWrites(seen), "nothing was written from the page").toEqual([]);
});

// Until J223 (John's word of 2026-12-14, of a blank pane over four rows) the down chevron, taken through every question that
// was left, ended the pass, and the pane stood clear over them, on no line since J126. Now the pass does not end while a row is
// left: from the last question the chevron starts it again at the list's top, and the pane shows a question throughout.
test("aQuestionMarkedReadLeavesAndTheChevronRoundThePassLeavesNoPaneClear", async ({ page, guard, browserName }) => {
  openForm("dev-permission");
  openForm("dev-menu");
  try {
    await openStream(page);
    const dialog = question(page, "dev-permission"), item = page.getByTestId("item");
    await expect(dialog).toBeVisible({ timeout: ROW_WAIT_MS });
    await expect(question(page, "dev-menu")).toBeVisible({ timeout: ROW_WAIT_MS });
    // The pass walks the stream under its filter, here its questions: unfiltered it would come to a session's chat
    // that waits on John. A chat in a pass is drawn by its own screen (ChatScreen: `chat`, `chat-back`), with Next
    // and Done for now, so the pass goes on through it; but this walk goes on by the item's own chevron and reads
    // the item's screen, neither of which a chat's screen draws.
    await page.getByTestId("filter-open").click();
    await page.locator('[data-testid="filter-kind"][data-kind="poll"]').check();
    await page.locator('[data-testid="filter-kind"][data-kind="yesno"]').check();
    await page.getByTestId("filter-done").click();
    await expect(page.getByTestId("filter-bar")).toBeVisible();

    // The dialog's question is marked read: it leaves the stream, and its session waits on.
    const id = await open(page, dialog);
    await page.getByTestId("item-menu").click();
    await page.getByTestId("menu-read").click();
    await expect(page.getByTestId("strip-line")).toHaveText("Marked read \u00B7 dev-permission");
    // The screen goes on from the question at his Mark read (J104), to the list's top row (J223): the down chevron then skips each question that is
    // left, and from the last of them comes round to the first it showed, the pass begun again. On the one question left it shows that question still.
    await expect(page.locator('[data-testid="item"][data-item="' + id + '"]'), "the screen went on from the question marked read").toHaveCount(0);
    await expect(item, "another question is shown").toHaveAttribute("data-item", /./);
    const walked: string[] = [];
    for (let skips = 0; skips < 40; skips += 1) {
      const shown = (await item.getAttribute("data-item")) ?? "";
      if (walked.includes(shown)) break;
      walked.push(shown);
      await page.getByTestId("item-next").click();
      await page.waitForTimeout(HAND_MS);
      // No pane is clear while a question is left: an item with its question stands after every press.
      await expect(item, "a question is shown after the down chevron on " + shown).toHaveAttribute("data-item", /./);
      await expect(page.getByTestId("panel-question")).not.toHaveText("");
    }
    expect([walked.length > 0, walked.length < 40, walked.includes(id)], "the walk came round, and never to the question marked read: " + walked.join(" ")).toEqual([true, true, false]);
    await expect(item, "round the pass, the first question it showed").toHaveAttribute("data-item", String(walked[0]));
    await takeSelectReports(guard, browserName, 1);
  } finally {
    // A question marked read is out of the stream for every test after this one: its dialog is answered in its pane.
    await answerDialogInThePane();
  }
});

// Every sync of a page, whatever its query.
const SYNCS = "**/v1/sync*";
// The line of an item that this build cannot be sure it reads as hera holds it (C11), under the bar's heading.
const IN_THE_PANE = "Answer at the terminal.";
// What an update that cannot be read holds in the place of its item's options: a text, where a list is.
const NO_LIST = "a form of the options that this build does not read";
// The name, on a page's window, of what ends the page's open streams (streamsCanBeEnded).
const END_STREAMS = "inboxE2eEndStreams";

// Every page of `context` that is loaded from now on has streams that the test can end (endTheStream): at each
// load, before any script of the page, the page's `fetch` is wrapped, so that the body of each answer to an opening
// of the stream (`/v1/stream`) is handed on as hera sends it until the page's own function of the name END_STREAMS
// is called, which ends it there, as a connection that hera or a proxy closed ends it. The request is the page's
// own, signed, and hera's to answer; every other call goes on as it was. A page whose stream ends syncs again
// after its delay with no word that it was hidden, so that nothing is purged: the one way a test has to bring a
// page a sync while what it holds in memory stands. No file of the product is changed.
async function streamsCanBeEnded(context: BrowserContext): Promise<void> {
  await context.addInitScript((name) => {
    const real = window.fetch, enders: (() => void)[] = [];
    Reflect.set(window, name, (): number => {
      const open = enders.splice(0);
      for (const end of open) end();
      return open.length;
    });
    window.fetch = async function (input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
      const response = await real.call(window, input, init);
      const address = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const upstream = response.body;
      if (new URL(address, location.href).pathname !== "/v1/stream" || !response.ok || upstream === null) return response;
      const reader = upstream.getReader();
      let over = false;
      const body = new ReadableStream<Uint8Array>({
        start: (controller) => {
          enders.push(() => {
            if (over) return;
            over = true;
            controller.close();
            void reader.cancel();
          });
        },
        pull: async (controller) => {
          try {
            const { done, value } = await reader.read();
            if (over) return;
            if (done) {
              over = true;
              controller.close();
            } else controller.enqueue(value);
          } catch (fault) {
            if (over) return;
            over = true;
            controller.error(fault);
          }
        },
        cancel: (reason) => {
          over = true;
          return reader.cancel(reason);
        },
      });
      return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
    };
  }, END_STREAMS);
}

// The one open stream of `page`, whose context took streamsCanBeEnded before the page was loaded, ends now.
async function endTheStream(page: Page): Promise<void> {
  const ended = await page.evaluate((name): unknown => {
    const end: unknown = Reflect.get(window, name);
    return typeof end === "function" ? end() : null;
  }, END_STREAMS);
  expect(ended, "the open streams of the page, which the test ended").toBe(1);
}

// Case 44 of the reviews' list (C0.2, C2.4; the session's `marksOf`, and `#heedMarks` of
// src/core/item/screenModel.ts). An update of an item that this build cannot read leaves what the page holds of the
// item marked: it needs the pane, takes no answer, and is read whole once more, and a copy read then, which hera
// served after the update, shows the item as hera holds it again. A second such update finds the snapshot marked
// already and that whole copy above it: unless the marks are counted, the copy, read before hera's latest word,
// goes on being shown and answered.
//
// dev-menu's question is on screen, with its options. Twice the page's stream is ended by the test, as a
// connection that was closed ends it, so that the page syncs anew with nothing purged, which a hidden page's sync
// would not show: a hidden page lets its whole copies go by itself. And to each of those two syncs the test joins
// one event, as `join` joins an item's: an `item` event that names dev-menu's question and holds hera's own item
// with a text in the place of its options, so that its data cannot be read and still names its item. Every whole
// read of the item is hera's own answer under a `rev` one above the snapshot's, as a copy read after an update is,
// and is held back by the test while it looks at the screen.
//
// After the first update the bar needs the pane; the read is let go, and the options are back: a whole copy,
// above the marked snapshot. After the second the bar needs the pane again, though that copy was held and nothing
// purged it: the options he saw stand, none to be pressed, a tap where the first option stood writes nothing, and
// on a keyboard a digit writes nothing either. The read that followed the second update is let go, and the item takes an answer again,
// as hera holds it. Nothing was written to any item.
test("anItemWhoseUpdateCannotBeReadTwiceNeedsThePane", async ({ fresh }, info) => {
  test.setTimeout(PANE_TEST_MS);
  openForm("dev-menu");
  const seen = watch(fresh);
  await streamsCanBeEnded(fresh);
  const page = await paired(fresh, "twice");
  await openStream(page);
  const item = page.getByTestId("item"), options = page.getByTestId("option"), reason = page.getByTestId("bar-reason"), line = page.getByTestId("freshness");
  const id = await openItem(page, "dev-menu");
  await expect(option(page, "1")).toBeEnabled();
  const whole = "/v1/items/" + id;
  await expect.poll(() => seen.responses("GET", whole).length, "the item's whole read, as hera served it").toBeGreaterThan(0);
  const heras = objectOf(member(seen.responses("GET", whole).at(-1)?.json, "item"));
  const rev = heras["rev"];
  if (typeof rev !== "number") throw new Error("hera's item has no rev");
  const at = await middleOf(option(page, "1"));
  const shown = await options.count();

  // The next sync brings one update of the item that cannot be read, where `owed` says so; and a whole read waits with the test where `gate` is set.
  let owed = false;
  let gate: Promise<void> | null = null, reads = 0;
  const endSyncs = await alter(page, SYNCS, (answer) => {
    if (!owed) return answer;
    owed = false;
    const sync = objectOf(answer), next = sync["next"], events: unknown = sync["events"];
    if (typeof next !== "number" || !Array.isArray(events)) throw new Error("hera's sync has no events where a test joins one");
    const joined: unknown[] = events;
    return { ...sync, events: [...joined, { seq: next + 1, at: sync["server_time"], type: "item", data: { ...heras, seq: next + 1, rev: rev + 1, options: NO_LIST } }] };
  });
  const endReads = await alter(page, "**" + whole, async (answer) => {
    reads += 1;
    if (gate !== null) await gate;
    return withItem(answer, { rev: rev + 1 });
  });
  // An update that cannot be read, brought by the sync that follows the stream's end, with the item's next whole
  // read held back: once the page is live again the bar needs the pane, and offers no answer. The page was never
  // told that it is hidden. The function given back lets the read go.
  const unreadUpdate = async (count: string): Promise<() => void> => {
    let letGo: () => void = () => undefined;
    gate = new Promise<void>((resolve) => { letGo = resolve; });
    const before = reads;
    owed = true;
    await endTheStream(page);
    await expect.poll(() => owed, { message: "the sync that follows the stream's end takes the " + count + " update", timeout: LIVE_WAIT_MS }).toBe(false);
    await expect(line).toHaveAttribute("data-state", "live", { timeout: LIVE_WAIT_MS });
    await expect(item, "after the " + count + " update that cannot be read").toHaveAttribute("data-bar", "needsPane", { timeout: ROW_WAIT_MS });
    await expect(item).toHaveAttribute("data-item", id);
    await expect(reason).toHaveText(IN_THE_PANE);
    // The options he saw stand where they stood, and none takes a press (John's word of 2026-12-03: nothing under his pointer changes but by
    // his own act); the bar the item has now, with its reason, its Pane and its Not a question, is laid over the screen's head. Until that
    // day's run of this case the options went, and on a phone that bar's Not a question stood where the first option had been: the tap below
    // marked the item so.
    await optionsStandInert(page);
    await expect(page.getByTestId("item-was").getByTestId("bar-reason")).toHaveText(IN_THE_PANE);
    expect(await options.count(), "the options that stand, as many as he saw").toBe(shown);
    await expect.poll(() => reads, "the item is read whole once more after the " + count + " update").toBeGreaterThan(before);
    await expect(page.getByTestId("cover"), "the page was not hidden").toBeHidden();
    return () => {
      gate = null;
      letGo();
    };
  };
  try {
    // The first update: the pane, until the whole copy that was read after it is held.
    const first = await unreadUpdate("first");
    first();
    await expect(item, "a whole copy above the marked snapshot shows the item as hera holds it").toHaveAttribute("data-bar", "options", { timeout: ROW_WAIT_MS });
    await expect(option(page, "1")).toBeEnabled();

    // The second: the copy read between the two is not the item as hera holds it, and the bar needs the pane again.
    const second = await unreadUpdate("second");
    if (info.project.name.endsWith("-phone")) await page.touchscreen.tap(at.x, at.y);
    else {
      await page.mouse.click(at.x, at.y);
      await page.keyboard.press("1");
    }
    await page.waitForTimeout(NOTHING_SENT_MS);
    expect(itemWrites(seen), "a tap where the first option stood, and a digit, under the bar that needs the pane").toEqual([]);
    await expect(item).toHaveAttribute("data-bar", "needsPane");
    await expect(item).toHaveAttribute("data-item", id);

    // The read that followed the second update is let go: the item takes an answer again.
    second();
    await expect(item).toHaveAttribute("data-bar", "options", { timeout: ROW_WAIT_MS });
    await expect(option(page, "1")).toBeEnabled();
  } finally {
    gate = null;
    await endReads();
    await endSyncs();
  }
  expect(itemWrites(seen), "nothing was written to any item").toEqual([]);
  expect(paneText("dev-menu"), "dev-menu's menu stands in its pane as it stood").toContain(MENU_OPEN);
});
