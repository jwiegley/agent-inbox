// The rule that stands over every other rule of the Inbox's list (John's word of 2026-12-03, from his phone: "The
// agent-inbox app on my phone is still inserting items in the inbox "under me" which twice this almost caused me to
// tap on the wrong button. If I see an option presented to me on the screen, what I see should never ever change
// until I've answered or moved on. This means that any new or changed items should always be inserted at the end,
// never at the position I'm currently viewing"): while rows are on his screen, no row moves, grows, shrinks or reads
// otherwise but in answer to his own press or scroll on this device, and what is new goes to the list's end.
//
// Each case does to the page what the day does to it with nothing pressed, and reads the list at every animation
// frame meanwhile (support/still.ts): no row that stood has another box, other words or another label on a control
// in any frame, and what came stands after every row that stood.
import type { Page } from "@playwright/test";
import { expect, pairIn, test } from "./fixtures";
import { answerMenuInThePane, declare, later, menuOf, openForm, paneKeys, pauseLoop, resumeLoop, scan, settleMenu } from "./support/fleet";
import { uniqueName } from "./support/gateway";
import { goOffline, goOnline, LIST_SETTLE_MS, open, openStream, question, refreshList, ROW_WAIT_MS, rowButton, rowOf, sectionOf, setVisibility, takeCutLines, waitedOut, WRITE_WAIT_MS } from "./support/page";
import { watchPanel, watchPoint, watchRows } from "./support/still";
import type { Watched } from "./support/still";

// A routine poll of the test's own.
const KEEP_OR_NOT: readonly string[] = ["--option", "A|Keep", "--option", "B|Let go", "--blocking"];
// How long hera has to say a question just asked a second time (stream.spec.ts, SECOND_WORD_MS).
const SECOND_WORD_MS = 12_000;
// How long the list is read after the page is shown again, or finds hera again: past the list's own waits (GATHER_MS, READY_WAIT_MS of src/core/stream/stable.ts).
const AFTER_MS = 5_000;

// What a watch saw is what the rule allows: nothing of a row that stood changed, and what came stands at the end.
function still(seen: Watched, what: string): void {
  expect(seen.frames, what + ": the frames read").toBeGreaterThan(10);
  expect(seen.changed, what + ": what changed of the rows that stood").toEqual([]);
  expect(seen.last.slice(0, seen.stood.length), what + ": the rows that stood, first in the list and in their order").toEqual(seen.stood);
  expect(seen.last.slice(seen.stood.length), what + ": what came, after them").toEqual(seen.came);
}

async function atTheList(page: Page): Promise<void> {
  await openStream(page);
  await expect(question(page, "dev-menu")).toBeVisible({ timeout: ROW_WAIT_MS });
  await page.waitForTimeout(SECOND_WORD_MS);
  await waitedOut(page, LIST_SETTLE_MS);
}

// The page put away and shown again, as his phone's is many times a day: with nothing new, and with a question
// that came while it was away. Until 2026-12-03 the page shown again sorted the list anew: the question that came
// stood at the list's top a moment later, and every row under it a row's height lower.
test("aPagePutAwayAndShownAgainMovesNoRowAndWhatCameMeanwhileIsAtTheEnd", async ({ fresh }) => {
  test.setTimeout(240_000);
  openForm("dev-menu");
  const { page } = await pairIn(fresh, uniqueName("still"));
  await atTheList(page);
  try {
    // Nothing new: the list is what it was, in every frame.
    let end = await watchRows(page);
    await setVisibility(page, "hidden");
    await page.waitForTimeout(2_000);
    await setVisibility(page, "visible");
    await page.waitForTimeout(AFTER_MS);
    const same = await end();
    still(same, "shown again, nothing new");
    expect(same.came, "nothing came").toEqual([]);

    // A question comes while the page is put away. Shown again, every row stands, and the question is at the end, under NEW.
    await setVisibility(page, "hidden");
    const asked = "ask:" + declare("dev-prose", ["--ask", "Keep every row where it stands?", ...KEEP_OR_NOT]);
    scan();
    await page.waitForTimeout(SECOND_WORD_MS);
    end = await watchRows(page);
    await setVisibility(page, "visible");
    await expect(rowOf(page, asked)).toBeVisible({ timeout: ROW_WAIT_MS });
    await page.waitForTimeout(AFTER_MS);
    const back = await end();
    still(back, "shown again, a question having come meanwhile");
    expect(back.came, "the question that came").toEqual([asked]);
    expect(await sectionOf(rowOf(page, asked)), "the part of the list the question stands in").toBe("new");
  } finally {
    await answerMenuInThePane();
  }
});

// hera lost and found again, as on a network that drops and returns, with a question that came meanwhile, dev-menu's:
// the rows stand through both, and the question is at the end.
test("heraLostAndFoundAgainMovesNoRowAndWhatCameMeanwhileIsAtTheEnd", async ({ fresh, guard }) => {
  test.setTimeout(240_000);
  await answerMenuInThePane();
  const { page } = await pairIn(fresh, uniqueName("still"));
  await openStream(page);
  await expect(page.getByTestId("row").first()).toBeVisible({ timeout: ROW_WAIT_MS });
  await page.waitForTimeout(SECOND_WORD_MS);
  await expect(question(page, "dev-menu"), "dev-menu asks nothing yet").toHaveCount(0);
  await waitedOut(page, LIST_SETTLE_MS);
  try {
    const end = await watchRows(page);
    await goOffline(page);
    openForm("dev-menu");
    await page.waitForTimeout(SECOND_WORD_MS);
    await goOnline(page);
    const menu = question(page, "dev-menu");
    await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
    await page.waitForTimeout(AFTER_MS);
    const seen = await end();
    still(seen, "hera lost and found again, a question having come meanwhile");
    expect(seen.came, "the question that came").toEqual([(await menu.getAttribute("data-item")) ?? ""]);
    expect(await sectionOf(menu), "the part of the list the question stands in").toBe("new");
    // The engine's own lines for the calls that were cut, where it writes any.
    takeCutLines(guard);
  } finally {
    await answerMenuInThePane();
  }
});

// A row hera takes, dev-menu's question answered at its terminal, with rows under it. Until 2026-12-03 the row went
// at once and every row under it came up by its height. It stands now, as it was drawn, a row of what was: inert,
// with a line saying that it waits no longer; and it stands through his next own answer on the list too, until the
// list is opened anew (his second word of 2026-12-03: nothing under his pointer changes but by his own act on it).
test("aRowHeraTakesStandsAsItWasThroughHisNextAnswer", async ({ fresh }) => {
  test.setTimeout(240_000);
  openForm("dev-menu");
  const { page } = await pairIn(fresh, uniqueName("still"));
  // A poll of the test's own, which comes at the list's end: there are rows under dev-menu's, and one of them is his to answer.
  const asked = "ask:" + declare("dev-prose", ["--ask", "Keep the row that hera took where it stands?", ...KEEP_OR_NOT]);
  scan();
  await atTheList(page);
  await expect(rowOf(page, asked)).toBeVisible({ timeout: ROW_WAIT_MS });
  const menu = question(page, "dev-menu"), id = (await menu.getAttribute("data-item")) ?? "";
  const end = await watchRows(page);
  await answerMenuInThePane();
  const was = page.locator('[data-testid="row"][data-was="' + id + '"]');
  await expect(was, "the row of what was").toBeVisible({ timeout: ROW_WAIT_MS + 30_000 });
  await page.waitForTimeout(AFTER_MS);
  const seen = await end();
  still(seen, "a row hera took");
  // The row says what became of its item. Another row may say the same in a run that asked more of the fleet before
  // this case, as an older poll of the same session that this case's own superseded: it stands as it was too.
  expect([seen.came, seen.stale[id]], "nothing came, and the row says what became of its item").toEqual([[], "gone: No longer waiting"]);
  // Nothing of it can be pressed: its own control and each option's button are disabled, and it is no item's row.
  expect(await was.locator("button, input").evaluateAll((all) => all.map((one) => (one as HTMLButtonElement).disabled)), "each control of the row of what was").not.toContain(false);
  await expect(rowOf(page, id)).toHaveCount(0);
  // His own answer on the poll: it goes at once (J100), and the row of what was stands, wherever a row that is no
  // row of what was stands under it once the poll has gone. With none it is the list's last row then, and leaves by
  // itself, with nothing under it to move (the case of the trailing rows, below): which of the two this list is
  // depends on where the rows of the cases before this one stand, and was the other in Firefox's run of this file.
  const poll = rowOf(page, asked);
  const order = await page.locator('[data-testid="stream"] [data-testid="row"]').evaluateAll((rows) => rows.map((row) => row.getAttribute("data-item") ?? "was " + (row.getAttribute("data-was") ?? "")));
  const stands = order.slice(order.indexOf("was " + id) + 1).some((row) => !row.startsWith("was ") && row !== asked);
  const chat = page.locator('[data-testid="row"][data-item][data-kind="chat"]').filter({ has: page.getByTestId("row-title").and(page.getByText("dev-prose", { exact: true })) });
  const said = (await chat.getByTestId("row-line").textContent()) ?? "";
  await poll.hover();
  await rowButton(poll, "answer:A").click();
  await expect(poll).toHaveCount(0, { timeout: WRITE_WAIT_MS });
  await expect(was, "the row of what was through his own press, in the list " + JSON.stringify(order)).toHaveCount(stands ? 1 : 0);
  // And what his answer brings a moment later moves no row: the session's chat says what he answered, in a line of
  // other words and often of another length, and its row keeps the box it had (src/ui/look/keptBox.ts). Until
  // 2026-12-03 the row grew by a line, four seconds after his press, and every row under it would have moved.
  await waitedOut(page, LIST_SETTLE_MS);
  const after = await watchRows(page);
  await expect(chat.getByTestId("row-line"), "the chat's row reads the session's later word").not.toHaveText(said, { timeout: ROW_WAIT_MS });
  await page.waitForTimeout(2_000);
  const later = await after();
  expect(later.moved, "what moved of any row after his answer").toEqual([]);
  await expect(chat, "the chat's row says that it keeps its box").toHaveAttribute("data-held", "true");
});

// A question that changes where it stands: the first step of dev-menu's form answered at its terminal, so that the
// item asks its second question under the same id. Until 2026-12-03 the row read the new question where it stood, its
// answers relabelled under his finger. It stands now as it was, inert, saying that it changed; and the item's row,
// with the new words and the new answers, is at the end.
test("aQuestionThatChangesLeavesItsRowAsItWasAndItsNewFormAtTheEnd", async ({ fresh }) => {
  test.setTimeout(240_000);
  await answerMenuInThePane();
  menuOf("form");
  try {
    const { page } = await pairIn(fresh, uniqueName("still"));
    await atTheList(page);
    const menu = question(page, "dev-menu"), id = (await menu.getAttribute("data-item")) ?? "";
    const first = (await menu.getByTestId("row-line").textContent()) ?? "";
    const end = await watchRows(page);
    paneKeys("dev-menu", ["Enter"]);
    scan();
    const was = page.locator('[data-testid="row"][data-was="' + id + '"]');
    await expect(was, "the row of what was").toBeVisible({ timeout: ROW_WAIT_MS });
    await page.waitForTimeout(AFTER_MS);
    const seen = await end();
    still(seen, "a question that changed");
    expect([seen.came, seen.stale], "the item's row came, and the row that stood says what became of its item").toEqual([[id + " (anew)"], { [id]: "changed: Changed: see the end" }]);
    await expect(was.getByTestId("row-line"), "the row of what was reads what it read").toHaveText(first);
    const anew = rowOf(page, id);
    await expect(anew.getByTestId("row-line"), "the item's row reads the second step's words").not.toHaveText(first);
    expect(await sectionOf(anew), "the part of the list the item's row stands in").toBe("new");
  } finally {
    settleMenu();
  }
});

// A Positron row keeps its box while its text is away (src/ui/look/keptBox.ts). The page lets go of every Positron
// text when it is put away (C1.6) and asks for it again when it is shown; since the list stands through that, the
// row was drawn of its first line alone meanwhile, shorter by its line and its options, and every row under it
// stood higher and came down again as the text returned. Here the text is held back while the page is put away and
// shown again, and then let go: the Positron row reads its first line alone and then its text again, which is the
// one thing the purge takes; no row, that one among them, has another box in any frame, and no other row reads
// otherwise.
test("aPositronRowKeepsItsBoxWhileItsTextIsAwayAndNoRowUnderItMoves", async ({ fresh }) => {
  test.setTimeout(240_000);
  const { page } = await pairIn(fresh, uniqueName("still"));
  // The rows' reads of Positron text, each of which waits for what the test holds it back by at that time, if anything.
  let holding: Promise<void> | null = null;
  await page.route((url) => url.pathname === "/v1/items" && url.searchParams.has("ids"), async (route) => {
    if (holding !== null) await holding;
    await route.continue();
  });
  const id = "ask:" + declare("dev-positron", ["--ask", "Keep the Positron row's box while its text is away?", ...KEEP_OR_NOT]);
  scan();
  await openStream(page);
  const row = rowOf(page, id);
  // The Positron row is drawn whole, with rows under it. It may have come while the list was shown, at the end and
  // out of view, where the page reads no text for it: his Refresh sorts it into the questions, the newest of them
  // and so the first, once hera has said both of its revisions.
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  await page.waitForTimeout(SECOND_WORD_MS);
  await row.scrollIntoViewIfNeeded();
  await expect(rowButton(row, "answer:A")).toBeVisible({ timeout: ROW_WAIT_MS });
  await refreshList(page);
  await row.scrollIntoViewIfNeeded();
  await expect(rowButton(row, "answer:A")).toBeVisible({ timeout: ROW_WAIT_MS });
  await waitedOut(page, LIST_SETTLE_MS);
  expect(await page.locator('[data-testid="row"][data-item="' + id + '"] ~ [data-testid="row"]').count(), "the rows under the Positron row").toBeGreaterThan(0);
  const end = await watchRows(page);
  let letGo: () => void = () => undefined;
  holding = new Promise<void>((resolve) => { letGo = resolve; });
  await setVisibility(page, "hidden");
  await setVisibility(page, "visible");
  // Its text is away: the row offers no answer, and is a Positron item's of its first line alone.
  await expect(rowButton(row, "answer:A")).toHaveCount(0, { timeout: ROW_WAIT_MS });
  await page.waitForTimeout(2_000);
  holding = null;
  letGo();
  await expect(rowButton(row, "answer:A")).toBeVisible({ timeout: ROW_WAIT_MS });
  await page.waitForTimeout(AFTER_MS);
  const seen = await end();
  expect(seen.frames, "the frames read").toBeGreaterThan(10);
  expect(seen.moved, "the rows whose box changed, or whose order did").toEqual([]);
  expect(seen.changed.filter((line) => !line.includes("the row of " + id + ": its ")), "what changed of any row but the Positron row").toEqual([]);
  expect(seen.changed.length, "the Positron row read otherwise while its text was away").toBeGreaterThan(0);
  expect(seen.last, "the rows at the end, as they stood").toEqual(seen.stood);
});

// The rule as John gave it, a hard stop (2026-12-03, after a row was put before the one his cursor was on: "Don't EVER
// insert new items above existing items. ALWAYS place them at the end of the list. If there is a button under my
// cursor, there should never, ever, be any way in which the content under that cursor can change without me
// explicitly changing it"). A pointer rests on the first answer of the list's last row, so that every other row is
// over it, and the day does to the page what it does with nothing pressed: the page is put away and shown; a
// question comes while it is away; hera is lost and found; hera takes a row over the pointer; a question comes, and
// changes. At every animation frame the control under the pointer is the same element, of the same row, with the
// same words, where it stood (support/still.ts, `watchPoint`); and then his own press there answers that row.
test("whatStandsUnderARestingPointerIsChangedByNoHandButHis", async ({ fresh, guard }) => {
  test.setTimeout(360_000);
  await answerMenuInThePane();
  openForm("dev-menu");
  const { page } = await pairIn(fresh, uniqueName("still"));
  await atTheList(page);
  try {
    // The test's poll comes at the list's end, and stands there once hera has said it twice.
    const asked = "ask:" + declare("dev-prose", ["--ask", "Does the answer under the pointer stay the answer under the pointer?", ...KEEP_OR_NOT]);
    scan();
    const poll = rowOf(page, asked), answer = rowButton(poll, "answer:A");
    await expect(poll).toBeVisible({ timeout: ROW_WAIT_MS });
    await poll.scrollIntoViewIfNeeded();
    await page.waitForTimeout(SECOND_WORD_MS);
    await waitedOut(page, LIST_SETTLE_MS);
    const box = await answer.boundingBox();
    if (box === null) throw new Error("the poll's first answer has no box");
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await waitedOut(page, LIST_SETTLE_MS);
    const end = await watchPoint(page, x, y);
    // Put away and shown again, with nothing new.
    await setVisibility(page, "hidden");
    await page.waitForTimeout(2_000);
    await setVisibility(page, "visible");
    await page.waitForTimeout(AFTER_MS);
    // A question comes while the page is put away.
    await setVisibility(page, "hidden");
    declare("dev-positron", ["--ask", "Did this question come while the pointer's page was put away?", ...KEEP_OR_NOT]);
    scan();
    await page.waitForTimeout(SECOND_WORD_MS);
    await setVisibility(page, "visible");
    await page.waitForTimeout(AFTER_MS);
    // hera is lost and found again.
    await goOffline(page);
    await page.waitForTimeout(2_000);
    await goOnline(page);
    await page.waitForTimeout(AFTER_MS);
    takeCutLines(guard);
    // hera takes a row over the pointer: dev-menu's question is answered at its terminal.
    const menu = (await question(page, "dev-menu").getAttribute("data-item")) ?? "";
    await answerMenuInThePane();
    await expect(page.locator('[data-testid="row"][data-was="' + menu + '"]'), "the row of what was, over the pointer").toBeVisible({ timeout: ROW_WAIT_MS + 30_000 });
    await page.waitForTimeout(AFTER_MS);
    // A question comes, and changes: dev-menu's form, whose first step is answered at its terminal.
    menuOf("form");
    await expect(question(page, "dev-menu")).toBeVisible({ timeout: ROW_WAIT_MS });
    await page.waitForTimeout(SECOND_WORD_MS);
    paneKeys("dev-menu", ["Enter"]);
    scan();
    await page.waitForTimeout(SECOND_WORD_MS);
    const seen = await end();
    expect(seen.frames, "the frames read").toBeGreaterThan(100);
    expect(seen.stood, "what stood under the pointer").toContain("row " + asked + " | row-action answer:A | ");
    expect([seen.changed, seen.replaced, seen.takes], "what changed under the pointer, the frames in which another element stood there, and whether it takes his press").toEqual([[], [], true]);
    // His own press there answers the row that stood there, and no other.
    await page.mouse.click(x, y);
    await expect(poll).toHaveCount(0, { timeout: WRITE_WAIT_MS });
  } finally {
    settleMenu();
  }
});

// What leaves by itself (stable.ts, `trailed`): a row of what was with no other row after it. Its going moves
// nothing that can be pressed, and John's word of 2026-12-03 is that he never sees entries he cannot interact with.
// The test's poll comes at the list's end, and its session moves on: hera takes the poll, whose row would stand as it
// was with a row after it, and here, the list's last, is gone. A pointer rests meanwhile on dev-menu's first answer,
// over it: the control under it is the same in every frame, and no row that stands has another box.
test("aRowOfWhatWasAtTheListsEndLeavesByItselfAndNothingUnderAPointerMoves", async ({ fresh }) => {
  test.setTimeout(240_000);
  openForm("dev-menu");
  const { page } = await pairIn(fresh, uniqueName("still"));
  await atTheList(page);
  const asked = "ask:" + declare("dev-prose", ["--ask", "Does the row of what was at the list's end leave by itself?", ...KEEP_OR_NOT]);
  scan();
  const poll = rowOf(page, asked);
  await expect(poll).toBeVisible({ timeout: ROW_WAIT_MS });
  await page.waitForTimeout(SECOND_WORD_MS);
  await waitedOut(page, LIST_SETTLE_MS);
  expect(await page.locator('[data-testid="stream"] [data-testid="row"]').last().getAttribute("data-item"), "the list's last row").toBe(asked);
  const menu = question(page, "dev-menu");
  await menu.scrollIntoViewIfNeeded();
  const box = await rowButton(menu, "answer:1").boundingBox();
  if (box === null) throw new Error("dev-menu's first answer has no box");
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await waitedOut(page, LIST_SETTLE_MS);
  const endPoint = await watchPoint(page, x, y), endRows = await watchRows(page);
  // The session moves on, and hera takes its poll.
  later("dev-prose", "Never mind.", { unposted: true });
  scan();
  await expect(poll, "the poll's own row").toHaveCount(0, { timeout: ROW_WAIT_MS + 30_000 });
  await page.waitForTimeout(AFTER_MS);
  const point = await endPoint(), rows = await endRows();
  await expect(page.locator('[data-testid="row"][data-was="' + asked + '"]'), "no row of what was stands at the list's end").toHaveCount(0);
  expect([point.changed, point.replaced, point.takes], "what changed under the pointer").toEqual([[], [], true]);
  // The poll's row is gone, and with it any row that hera took with it and that then stood last, as the session's chat does once it asks nothing
  // more: the rows that stand are the first of those that stood, in their order, and none of them has another box in any frame.
  expect(rows.moved.filter((line) => !line.endsWith(" is not drawn")), "what moved of the rows that stand").toEqual([]);
  expect(rows.last.length, "the rows that stand").toBeLessThan(rows.stood.length);
  expect(rows.last, "the rows that stand, the first of those that stood").toEqual(rows.stood.slice(0, rows.last.length));
  expect(await page.locator('[data-testid="stream"] [data-testid="row"]').last().getAttribute("data-item"), "the list's last row is an item's own").not.toBeNull();
});

// The same rule on an item's own page (src/ui/item/Panel.tsx, `kept.seen`): an option he can see is never moved,
// relabelled or taken from under him. Until 2026-12-03 an item whose question was answered at its terminal while he
// read it lost its options in one drawing, and the panel was laid out anew around the line that took their place:
// the first control of the bar stood 107 px lower. Here the first step of dev-menu's form is answered at its
// terminal while its page is open, so that hera reads the question again and it then asks its second step under the
// same id. Every control of the panel stands where it stood in every frame, with the words it had, disabled; what
// the bar says now is laid over the screen's head and reaches no control; and his own press there, Show new version,
// brings the second step.
test("anItemsOptionsStandAsTheyWereWhenItsQuestionChangesAndTheNewOnesComeAtHisPress", async ({ fresh }) => {
  test.setTimeout(240_000);
  await answerMenuInThePane();
  menuOf("form");
  try {
    const { page } = await pairIn(fresh, uniqueName("still"));
    await atTheList(page);
    await open(page, question(page, "dev-menu"));
    const options = page.getByTestId("panel").getByTestId("option");
    await expect(options.first()).toBeEnabled({ timeout: ROW_WAIT_MS });
    const first = await options.allTextContents();
    const end = await watchPanel(page);
    paneKeys("dev-menu", ["Enter"]);
    scan();
    const changed = page.getByTestId("item-was").getByTestId("bar-changed");
    await expect(changed, "the bar says that the question changed").toBeVisible({ timeout: ROW_WAIT_MS + 30_000 });
    await page.waitForTimeout(AFTER_MS);
    const seen = await end();
    expect(seen.frames, "the frames read").toBeGreaterThan(10);
    expect(seen.stood.length, "the controls that stood").toBeGreaterThan(1);
    expect([seen.changed, seen.covered], "what changed of a control that stood, and where the line reached one").toEqual([[], []]);
    // Each control stands as it was and takes no press.
    expect(await page.getByTestId("panel").locator("button").evaluateAll((all) => all.map((one) => (one as HTMLButtonElement).disabled)), "each control of the panel").not.toContain(false);
    expect(await options.allTextContents(), "the options, as they read").toEqual(first);
    // His own press takes the new version: the second step's options, his to answer.
    await changed.click();
    await expect(page.getByTestId("item-was")).toHaveCount(0);
    await expect(options.first()).toBeEnabled({ timeout: ROW_WAIT_MS });
    expect(await options.allTextContents(), "the second step's options").not.toEqual(first);
  } finally {
    settleMenu();
  }
});

// And an item answered at its terminal while he reads it: its options stand as they were, disabled, and the line it
// closed on with its Next is over the screen's head.
test("anItemsOptionsStandAsTheyWereWhenHeraTakesItAndItsLineIsOverTheScreensHead", async ({ fresh }) => {
  test.setTimeout(240_000);
  openForm("dev-menu");
  const { page } = await pairIn(fresh, uniqueName("still"));
  await atTheList(page);
  await open(page, question(page, "dev-menu"));
  const options = page.getByTestId("panel").getByTestId("option");
  await expect(options.first()).toBeEnabled({ timeout: ROW_WAIT_MS });
  const first = await options.allTextContents();
  const end = await watchPanel(page);
  await answerMenuInThePane();
  const next = page.getByTestId("item-was").getByTestId("bar-next");
  await expect(next, "the line the item closed on has its Next").toBeVisible({ timeout: ROW_WAIT_MS + 30_000 });
  await page.waitForTimeout(AFTER_MS);
  const seen = await end();
  expect(seen.frames, "the frames read").toBeGreaterThan(10);
  expect([seen.changed, seen.covered], "what changed of a control that stood, and where the line reached one").toEqual([[], []]);
  expect(await page.getByTestId("panel").locator("button").evaluateAll((all) => all.map((one) => (one as HTMLButtonElement).disabled)), "each control of the panel").not.toContain(false);
  expect(await options.allTextContents(), "the options, as they read").toEqual(first);
  expect(seen.said, "what is laid over the head").not.toBeNull();
});

// The item's page with nothing pressed, a pointer at rest on its first option: the page is put away and shown, and
// hera is lost and found again, as on a phone whose network drops and returns. The control under the pointer is the
// same element with the same words where it stood in every frame, and no control of the panel moves. Until
// 2026-12-03 the line that says what an answer does while hera cannot be reached came over the options and went
// again, in room of its own: every option stood a line lower while hera was lost.
test("anItemsOptionsStandWhileThePageIsPutAwayAndWhileHeraIsLostAndFound", async ({ fresh, guard }) => {
  test.setTimeout(240_000);
  openForm("dev-menu");
  const { page } = await pairIn(fresh, uniqueName("still"));
  await atTheList(page);
  await open(page, question(page, "dev-menu"));
  const options = page.getByTestId("panel").getByTestId("option");
  await expect(options.first()).toBeEnabled({ timeout: ROW_WAIT_MS });
  const box = await options.first().boundingBox();
  if (box === null) throw new Error("the first option has no box");
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.waitForTimeout(1_000);
  const endPoint = await watchPoint(page, x, y), endPanel = await watchPanel(page);
  await setVisibility(page, "hidden");
  await page.waitForTimeout(2_000);
  await setVisibility(page, "visible");
  await page.waitForTimeout(AFTER_MS);
  await goOffline(page);
  await page.waitForTimeout(3_000);
  await goOnline(page);
  await page.waitForTimeout(AFTER_MS);
  takeCutLines(guard);
  const point = await endPoint(), panel = await endPanel();
  expect(point.frames, "the frames read").toBeGreaterThan(100);
  expect(point.stood, "what stood under the pointer").toContain("option 1");
  expect([point.changed, point.replaced], "what changed under the pointer, and the frames in which another element stood there").toEqual([[], []]);
  expect(panel.changed, "what changed of any control of the panel").toEqual([]);
});

// A second tap where he has just answered (John's ruling of 2026-12-03, by box, on the numbers of that day: "Keep
// 300 ms"). His answer takes its row at the press (J100), and the rows under it come up into its place (J114). For
// the slide's time no row takes a pointer, and a row that came to its place takes no write for the list's settle
// time, 300 ms in all (LIST_SETTLE_MS of src/core/stream/stillness.ts): a second tap at the same point inside that
// time answers nothing. From then on the row that stands there is his to answer, and a tap there answers it: his
// choice, so that tap, read, tap in one place works. This case pins both sides, so that nobody lengthens or shortens
// the time unasked: the test's own poll over another poll of the test's, a second tap at once, which sends nothing;
// and then, with the first poll asked anew, a second tap past the time, which answers the poll that came up.
test("aSecondTapWhereHeAnsweredAnswersNothingInsideTheSettleTimeAndTheRowNowThereAfterIt", async ({ fresh }) => {
  test.setTimeout(300_000);
  openForm("dev-menu");
  const { page } = await pairIn(fresh, uniqueName("still"));
  const sent: string[] = [];
  page.on("request", (request) => {
    const found = /\/v1\/items\/([^/]+)\/answer$/.exec(new URL(request.url()).pathname);
    if (request.method() === "POST" && found !== null) sent.push(decodeURIComponent(found[1] ?? ""));
  });
  await atTheList(page);
  const press = (x: number, y: number): Promise<void> => (test.info().project.name.includes("phone") ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  // In the page: each press as it comes down, with its time and the row and control under it.
  await page.evaluate(() => {
    const kept: [number, string][] = [];
    Reflect.set(window, "__stillTaps", kept);
    window.addEventListener("pointerdown", (event) => {
      const control = document.elementFromPoint(event.clientX, event.clientY)?.closest("button") ?? null, row = control?.closest('[data-testid="row"]') ?? null;
      kept.push([performance.now(), (row?.getAttribute("data-item") ?? "no row") + " " + (control?.getAttribute("data-action") ?? "no control") + (control !== null && control.disabled ? " disabled" : "")]);
    }, { capture: true });
  });
  const taps = (): Promise<[number, string][]> => page.evaluate(() => Reflect.get(window, "__stillTaps") as [number, string][]);
  // The poll that comes up: another session's, of the same shape, so that its first answer stands where the first poll's stood.
  const under = "ask:" + declare("dev-positron", ["--ask", "Is this the poll that comes up under his second tap?", ...KEEP_OR_NOT]);
  scan();
  // His poll, the newest and so the first of a list opened anew, with the other directly under it; and the point of its first answer.
  const twoTaps = async (wait: number): Promise<{ asked: string; gap: number; second: string }> => {
    const asked = "ask:" + declare("dev-prose", ["--ask", "Is this the poll he answers, " + String(wait) + " ms before his second tap?", ...KEEP_OR_NOT]);
    scan();
    await expect(rowOf(page, asked)).toBeVisible({ timeout: ROW_WAIT_MS });
    await expect(rowOf(page, under)).toBeVisible({ timeout: ROW_WAIT_MS });
    await page.waitForTimeout(SECOND_WORD_MS);
    await refreshList(page);
    await expect(rowButton(rowOf(page, under), "answer:A")).toBeVisible({ timeout: ROW_WAIT_MS });
    await waitedOut(page, LIST_SETTLE_MS);
    const order = await page.locator('[data-testid="stream"] [data-testid="row"]').evaluateAll((rows) => rows.map((row) => row.getAttribute("data-item")));
    expect(order.slice(0, 2), "his poll first, and the other poll under it").toEqual([asked, under]);
    const box = await rowButton(rowOf(page, asked), "answer:A").boundingBox();
    if (box === null) throw new Error("his poll's first answer has no box");
    const before = (await taps()).length;
    await press(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(wait);
    await press(box.x + box.width / 2, box.y + box.height / 2);
    const made = (await taps()).slice(before);
    await page.waitForTimeout(2_000);
    return { asked, gap: Math.round((made[1]?.[0] ?? 0) - (made[0]?.[0] ?? 0)), second: made[1]?.[1] ?? "" };
  };
  // At once: inside the settle time, where the machine is quick enough to tap twice in it.
  const early = await twoTaps(60);
  test.skip(early.gap >= LIST_SETTLE_MS - 40, "the second tap came " + String(early.gap) + " ms after the first: this machine cannot tap twice inside the settle time now");
  expect([sent, early.second.endsWith(" answer:A") && !early.second.endsWith("disabled") ? early.second : "nothing that takes a press"],
    "what a second tap " + String(early.gap) + " ms after his answer sent, and what it landed on").toEqual([[early.asked], "nothing that takes a press"]);
  await expect(rowOf(page, under), "the poll that came up stands, unanswered").toBeVisible();
  // Past the settle time: the row that stands there now is answered.
  const late = await twoTaps(LIST_SETTLE_MS + 120);
  expect(late.gap, "the second tap's time after the first").toBeGreaterThanOrEqual(LIST_SETTLE_MS);
  expect([sent, late.second], "what a second tap " + String(late.gap) + " ms after his answer sent, and what it landed on").toEqual([[early.asked, late.asked, under], under + " answer:A"]);
});

// A list that comes by no press of his (the lead's ruling of 2026-12-03, on that day's numbers). In one column an
// item's page stands in the list's place. He answers a form's step there, the step stands for its next one, and where
// none comes the page gives way to the list by itself, 15 s after his press (the item's model, `#endStep`): rows are
// drawn where the step's options stood, an answer of one where his finger last was. The settle time alone held such
// a list: a tap 384 ms after its first frame answered a row he had not seen come. It now holds every row for the
// rest time, 600 ms from its first frame (REST_MS of src/core/stream/stillness.ts, `cameUnasked`), as a row that
// another hand brought under a pointer at rest is held: a tap at a row's answer inside that time sends nothing, and
// one after it answers the row. The list after his own answer keeps its 300 ms (the case before this one).
//
// Beside the list, from 700, the same end clears the pane and no list comes: what stands where he pressed is no
// control, and a press of a mouse at rest there sends nothing.
test("aListThatComesByItselfAtAFormsEndTakesNoTapForTheRestTimeAndTheRowThereAfterIt", async ({ fresh }) => {
  test.setTimeout(240_000);
  const REST_MS = 600;
  const phone = test.info().project.name.includes("phone");
  await answerMenuInThePane();
  menuOf("form");
  let held = false;
  try {
    const { page } = await pairIn(fresh, uniqueName("still"));
    const sent: string[] = [];
    page.on("request", (request) => {
      const found = /\/v1\/items\/([^/]+)\/answer$/.exec(new URL(request.url()).pathname);
      if (request.method() === "POST" && found !== null) sent.push(decodeURIComponent(found[1] ?? ""));
    });
    await openStream(page);
    // A poll of another session's stands in the list, so that a row with answers is there when the list comes.
    const poll = "ask:" + declare("dev-prose", ["--ask", "Is this the row under his finger when the list comes by itself?", ...KEEP_OR_NOT]);
    scan();
    await expect(rowOf(page, poll)).toBeVisible({ timeout: ROW_WAIT_MS });
    await question(page, "dev-menu").waitFor({ timeout: ROW_WAIT_MS });
    await page.waitForTimeout(SECOND_WORD_MS);
    const form = (await question(page, "dev-menu").getAttribute("data-item")) ?? "";
    await open(page, question(page, "dev-menu"));
    const first = page.getByTestId("panel").getByTestId("option").first();
    await first.waitFor();
    await page.waitForTimeout(1_000);
    const box = await first.boundingBox();
    if (box === null) throw new Error("the step's first option has no box");
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    // In the page: each press as it comes down, with its time and what stood under it.
    await page.evaluate(() => {
      const kept: [number, string][] = [];
      Reflect.set(window, "__stillTaps", kept);
      window.addEventListener("pointerdown", (event) => {
        const control = document.elementFromPoint(event.clientX, event.clientY)?.closest("button") ?? null, row = control?.closest('[data-testid="row"]') ?? null;
        kept.push([performance.now(), (row?.getAttribute("data-item") ?? "no row") + " " + (control?.getAttribute("data-action") ?? "no control") + (control !== null && control.disabled ? " disabled" : "")]);
      }, { capture: true });
    });
    // No pass of the fleet's loop meanwhile, so that no next step comes in the time the page waits for one.
    pauseLoop();
    held = true;
    // His answer to the step.
    if (phone) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
    await expect.poll(() => sent, "his answer to the step").toEqual([form]);
    // The first frame in which the step is gone: in one column a row of the list stands with no item's page over it, and beside the list the pane holds no option.
    // It says when, where the poll's first answer stands, and what stands where he pressed.
    const came = await page.evaluate(([px, py, id, one]) => new Promise<{ at: number; x: number; y: number; under: string } | null>((done) => {
      const began = performance.now();
      const read = (): void => {
        const item = document.querySelector('[data-testid="item"]'), option = document.querySelector('[data-testid="item"] [data-testid="option"]');
        const answer = document.querySelector('[data-testid="row"][data-item="' + String(id) + '"] [data-action="answer:A"]');
        const box = answer?.getBoundingClientRect() ?? null;
        const gone = one === true ? item === null || item.getBoundingClientRect().width === 0 : option === null;
        if (gone && box !== null && box.width > 0) {
          const hit = document.elementFromPoint(Number(px), Number(py)), control = hit?.closest("button, a, input, textarea, summary, [role='button']") ?? null;
          done({ at: performance.now(), x: box.left + box.width / 2, y: box.top + box.height / 2,
            under: control === null ? "no control" : (control.getAttribute("data-testid") ?? control.tagName.toLowerCase()) + (control instanceof HTMLButtonElement && control.disabled ? " disabled" : " takes a press") });
        } else if (performance.now() - began > 40_000) done(null);
        else requestAnimationFrame(read);
      };
      requestAnimationFrame(read);
    }), [x, y, poll, phone] as const);
    if (came === null) throw new Error("the step he answered still stood 40 s after his answer");
    const taps = (): Promise<[number, string][]> => page.evaluate(() => Reflect.get(window, "__stillTaps") as [number, string][]);
    if (!phone) {
      // Beside the list: the pane is clear, nothing where he pressed takes a press, and a press of the mouse at rest there, with no move, sends nothing.
      expect(came.under, "what stands where he pressed once the pane is clear").toBe("no control");
      await page.waitForTimeout(REST_MS + 100);
      await page.mouse.down();
      await page.mouse.up();
      await page.waitForTimeout(1_500);
      expect([sent, (await taps())[1]?.[1]], "what a press at rest sent once the pane was clear, and what it landed on").toEqual([[form], "no row no control"]);
      return;
    }
    // In one column: a tap at the poll's first answer inside the rest time, and one after it.
    await page.waitForTimeout(REST_MS - 190);
    await page.touchscreen.tap(came.x, came.y);
    await page.waitForTimeout(REST_MS + 120 - (REST_MS - 190) - 60);
    await page.touchscreen.tap(came.x, came.y);
    await page.waitForTimeout(2_000);
    const made = (await taps()).slice(1).map(([at, what]) => [Math.round(at - came.at), what] as const);
    const early = made[0] ?? [0, ""], late = made[1] ?? [0, ""];
    test.skip(early[0] >= REST_MS - 40, "the first tap came " + String(early[0]) + " ms after the list's first frame: this machine cannot tap inside the rest time now");
    // Past the old settle time and inside the rest time: the tap finds the answer waiting, and sends nothing.
    expect(early[0], "the first tap's time after the list's first frame").toBeGreaterThanOrEqual(LIST_SETTLE_MS);
    expect(early[1], "what a tap " + String(early[0]) + " ms after the list came landed on").toBe(poll + " answer:A disabled");
    // After the rest time the row is his to answer.
    expect(late[0], "the second tap's time after the list's first frame").toBeGreaterThanOrEqual(REST_MS);
    expect([sent, late[1]], "what the taps " + String(early[0]) + " and " + String(late[0]) + " ms after the list came sent, and what the second landed on").toEqual([[form, poll], poll + " answer:A"]);
  } finally {
    if (held) resumeLoop();
    settleMenu();
  }
});

// Beside the list, the pane shows only what the list shows (John, 2026-12-03, a third time: "I'm still seeing an entry
// on the right even when the Inbox has nothing left in it to click on"; the lead's ruling of that day). The page cleared
// the pane once the Inbox listed nothing, by the whole count, which a filter leaves as it is: under a filter that hides
// every row the list read empty and the item stood on beside it. It reads what the list shows now (the view's
// `showing`; App.tsx): dev-menu's routine question is in the pane, and the filter is set to the polls that are risky,
// of which the fleet has none (its risky item is a permission's yes or no), so that it hides every row: the pane is
// clear. The title keeps the whole number, and the filter's bar says what it hides.
test("aFilterThatHidesEveryRowLeavesThePaneClearAsAtAnEmptyInbox", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the projects that draw the list beside the item");
  test.setTimeout(240_000);
  await answerMenuInThePane();
  openForm("dev-menu");
  try {
    const { page } = await pairIn(fresh, uniqueName("still"));
    await openStream(page);
    const menu = question(page, "dev-menu"), item = page.getByTestId("item"), rows = page.locator('[data-testid="stream"] [data-testid="row"]');
    await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
    const id = await open(page, menu);
    await expect(item).toHaveAttribute("data-item", id);
    const listed = await rows.count();
    // The polls that are risky: no row of the list is one.
    await page.getByTestId("filter-open").click();
    await page.locator('[data-testid="filter-kind"][data-kind="poll"]').check();
    await page.getByTestId("filter-risky").check();
    await expect(rows, "the rows the list shows under the filter").toHaveCount(0);
    await expect(page.getByTestId("filter-bar")).toContainText(String(listed) + " hidden");
    // The pane is clear, at the stream's own route; the title still counts what the Inbox lists.
    await expect(item, "the item, beside a list that shows nothing").toHaveCount(0, { timeout: 15_000 });
    await expect(page).toHaveURL(/\/stream$/);
    await expect(page.getByTestId("stream-title")).toHaveText(new RegExp("^Inbox " + String(listed) + "\\b"));
    // The filter's panel shut and the filter cleared, the rows are back, and the pane stays as he left it.
    await page.getByTestId("filter-done").click();
    await page.getByTestId("filter-clear").click();
    await expect(rows).toHaveCount(listed);
    await expect(item).toHaveCount(0);
  } finally {
    settleMenu();
  }
});

// A tap on a row that another hand has just moved (the lead's ruling of 2026-12-04). On a phone no pointer rests on
// the list, and a row of what was leaves by itself (John's word of that night: no Refresh, the list keeps itself):
// dev-menu's question is answered at its terminal, its row goes, and the test's poll under it comes up by a row,
// under no finger. It took a tap from the list's settle time on, 300 ms; it is held now for the rest time, 600 ms
// from its coming (REST_MS of src/core/stream/stillness.ts, `byOther`), as it takes no click of a mouse at rest: a
// tap on its answer some 400 ms after it began to move sends nothing, and one some 700 ms after answers it. A row
// that his own answer brings up keeps its 300 ms (the case of the second tap, above).
test("aTapOnARowThatCameUpByAnotherHandsDoingIsHeldForTheRestTime", async ({ fresh }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: a finger, and no pointer that rests on the list");
  test.setTimeout(240_000);
  const REST_MS = 600;
  await answerMenuInThePane();
  openForm("dev-menu");
  try {
    const { page } = await pairIn(fresh, uniqueName("still"));
    const sent: string[] = [];
    page.on("request", (request) => {
      const found = /\/v1\/items\/([^/]+)\/answer$/.exec(new URL(request.url()).pathname);
      if (request.method() === "POST" && found !== null) sent.push(decodeURIComponent(found[1] ?? ""));
    });
    await openStream(page);
    const menu = question(page, "dev-menu");
    await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
    // The test's poll comes while the list is shown, and so at its end, under dev-menu's row.
    const asked = "ask:" + declare("dev-prose", ["--ask", "Is a tap held on the row that comes up by itself?", ...KEEP_OR_NOT]);
    scan();
    const poll = rowOf(page, asked), answer = rowButton(poll, "answer:A");
    await expect(answer).toBeVisible({ timeout: ROW_WAIT_MS });
    await page.waitForTimeout(SECOND_WORD_MS);
    await waitedOut(page, LIST_SETTLE_MS);
    const order = await page.locator('[data-testid="stream"] [data-testid="row"]').evaluateAll((rows) => rows.map((row) => row.getAttribute("data-item")));
    expect(order.indexOf((await menu.getAttribute("data-item")) ?? ""), "dev-menu's row stands over the poll's").toBeLessThan(order.indexOf(asked));
    // In the page: each press as it comes down, with its time and what stood under it; and the first frame in which the poll's row stands higher.
    await page.evaluate(() => {
      const kept: [number, string][] = [];
      Reflect.set(window, "__heldTaps", kept);
      window.addEventListener("pointerdown", (event) => {
        const control = document.elementFromPoint(event.clientX, event.clientY)?.closest("button") ?? null, row = control?.closest('[data-testid="row"]') ?? null;
        kept.push([performance.now(), (row?.getAttribute("data-item") ?? "no row") + " " + (control?.getAttribute("data-action") ?? "no control") + (control !== null && control.disabled ? " disabled" : "")]);
      }, { capture: true });
    });
    const cameUp = page.evaluate((id) => new Promise<number | null>((done) => {
      const row = (): Element | null => document.querySelector('[data-testid="row"][data-item="' + id + '"]');
      const stood = row()?.getBoundingClientRect().top ?? 0, began = performance.now();
      const read = (): void => {
        const top = row()?.getBoundingClientRect().top;
        if (top !== undefined && top < stood - 1) done(performance.now());
        else if (performance.now() - began > 90_000) done(null);
        else requestAnimationFrame(read);
      };
      requestAnimationFrame(read);
    }), asked);
    // hera takes dev-menu's question: answered at its terminal. Its row goes by itself, and the poll's comes up.
    await answerMenuInThePane();
    const at = await cameUp;
    if (at === null) throw new Error("the poll's row had not come up 90 s after dev-menu's question was answered at its terminal");
    const tap = async (): Promise<void> => {
      const box = await answer.boundingBox();
      if (box === null) throw new Error("the poll's first answer has no box");
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    };
    // The first frame, at or after the page's time `from`, in which the poll's answer is drawn live: its time in the page.
    const live = (from: number): Promise<number> => page.evaluate(([id, when]) => new Promise<number>((done) => {
      const read = (): void => {
        const button = document.querySelector('[data-testid="row"][data-item="' + String(id) + '"] [data-action="answer:A"]');
        const now = performance.now();
        if (button instanceof HTMLButtonElement && !button.disabled && now >= Number(when)) done(now);
        else requestAnimationFrame(read);
      };
      requestAnimationFrame(read);
    }), [asked, from] as const);
    // The row's settle time is over when its answer is drawn live again, and that is drawn when the time is over, by the screen's own timer: not
    // seconds later, at the next drawing something else asks for (the timer was once set as the drawing was committed, from a reading taken then,
    // and a row whose time a second drawing had begun anew stood held until hera's next word).
    expect((await live(at)) - at, "ms from the row's coming up to its answer drawn live").toBeLessThan(LIST_SETTLE_MS + 700);
    // A tap 400 ms after the row came up: past the settle time, and inside the rest time.
    await live(at + 400);
    await tap();
    const taps = async (): Promise<(readonly [number, string])[]> => (await page.evaluate(() => Reflect.get(window, "__heldTaps") as [number, string][])).map(([when, what]) => [Math.round(when - at), what] as const);
    const first = (await taps())[0];
    test.skip(first === undefined || first[0] >= REST_MS - 40, "the first tap came down " + String(first?.[0]) + " ms after the row came up, too late to fall inside the rest time: the machine's load, and nothing of the page's");
    // That tap, on an answer drawn live, is not taken: the row was moved by another hand less than the rest time ago.
    await page.waitForTimeout(150);
    expect(sent, "what the tap inside the rest time sent").toEqual([]);
    await expect(poll).toBeVisible();
    // And one 700 ms after it came up, past the rest time, answers the poll: the tap that was refused left nothing behind that a later one waits on.
    await live(at + 700);
    await tap();
    await expect(poll, "the poll, answered by the second tap").toHaveCount(0, { timeout: WRITE_WAIT_MS });
    await expect.poll(() => sent, { timeout: WRITE_WAIT_MS, message: "the answers sent: the poll's, once" }).toEqual([asked]);
    const both = await taps();
    expect(both.map(([, what]) => what), "what the two taps landed on: the poll's answer, drawn live, both times").toEqual([asked + " answer:A", asked + " answer:A"]);
    expect(both[1]?.[0] ?? 0, "ms from the row's coming up to the tap that answered").toBeGreaterThanOrEqual(REST_MS);
    test.info().annotations.push({ type: "taps", description: JSON.stringify(both) });
  } finally {
    settleMenu();
  }
});
