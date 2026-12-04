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
import type { Locator, Page } from "@playwright/test";
import { expect, pairIn, test } from "./fixtures";
import { answerMenuInThePane, declare, later, menuOf, openForm, paneKeys, pauseLoop, resumeLoop, scan, settleMenu } from "./support/fleet";
import { uniqueName } from "./support/gateway";
import { goOffline, goOnline, leaveTheList, LIST_SETTLE_MS, longStream, middleOf, open, openListAnew, openStream, question, ROW_START, ROW_WAIT_MS, rowButton, rowOf, sectionOf, setVisibility, takeCutLines, waitedOut, WRITE_WAIT_MS } from "./support/page";
import { heldOnTheStream, holdTheStream, letTheStreamGo, movedOver, streamsCanBeHeld, watchPanel, watchPoint, watchRows } from "./support/still";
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

// The list, with rows, while dev-menu asks nothing: what a case then has the fleet ask comes at the list's end, in the order it is asked in.
async function atTheListWithoutTheMenu(page: Page): Promise<void> {
  await openStream(page);
  await expect(page.getByTestId("row").first()).toBeVisible({ timeout: ROW_WAIT_MS });
  await page.waitForTimeout(SECOND_WORD_MS);
  await expect(question(page, "dev-menu"), "dev-menu asks nothing yet").toHaveCount(0);
}

// The list's rows in their order: an item's row by its id, and a row of what was by `was` and its item's id.
function order(page: Page): Promise<string[]> {
  return page.locator('[data-testid="stream"] [data-testid="row"]').evaluateAll((rows) => rows.map((row) => row.getAttribute("data-item") ?? "was " + (row.getAttribute("data-was") ?? "")));
}

// The row of what was of the item `id` (src/ui/stream/Row.tsx's WasRow).
function wasRow(page: Page, id: string): Locator {
  return page.locator('[data-testid="row"][data-was="' + id + '"]');
}

// dev-menu asks its question while the list is shown: its row, at the list's end; `but` is the question it asked before, whose row is none of it.
async function menuComes(page: Page, but: string | null = null): Promise<string> {
  openForm("dev-menu");
  const menu = question(page, "dev-menu");
  await expect.poll(async () => ((await menu.count()) === 0 ? null : menu.getAttribute("data-item")), { message: "dev-menu's question, asked anew", timeout: ROW_WAIT_MS }).not.toBe(but);
  return (await menu.getAttribute("data-item")) ?? "";
}

// A poll of the test's own, asked of the session `title` while the list is shown: its row, at the list's end.
async function pollComes(page: Page, title: string, words: string): Promise<string> {
  const asked = "ask:" + declare(title, ["--ask", words, ...KEEP_OR_NOT]);
  scan();
  await expect(rowOf(page, asked)).toBeVisible({ timeout: ROW_WAIT_MS });
  return asked;
}

// hera has said twice what was just asked, and the rows that came have stood their settle time: they are the list's last, in the order `last`.
async function saidTwice(page: Page, last: readonly string[]): Promise<void> {
  await page.waitForTimeout(SECOND_WORD_MS);
  await waitedOut(page, LIST_SETTLE_MS);
  expect((await order(page)).slice(-last.length), "the list's last rows, in the order they came").toEqual(last);
}

// A point beside the list, at the height `y`: in the pane, and over nothing of the list.
async function besideTheList(page: Page, y: number): Promise<{ x: number; y: number }> {
  const at = await page.getByTestId("stream").evaluate((root, height) => {
    const x = Math.min(window.innerWidth - 40, root.getBoundingClientRect().right + 200), hit = document.elementFromPoint(x, height);
    return { x, inside: hit !== null && root.contains(hit) };
  }, y);
  expect(at.inside, "whether the point beside the list is over the list").toBe(false);
  return { x: at.x, y };
}

// His own answer A to the poll `id`, by a pointer brought onto its row: the row goes at his press (J100).
async function answered(page: Page, id: string): Promise<void> {
  const row = rowOf(page, id);
  await row.hover();
  await rowButton(row, "answer:A").click();
  await expect(row).toHaveCount(0, { timeout: WRITE_WAIT_MS });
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
// at once and every row under it came up by its height. From then it stood, as it was drawn, a row of what was: inert,
// with a line saying that it waits no longer, until the list was opened anew, by his Refresh among other things. Since
// J147 (John, 2026-12-04: "I don't want to ever have to click the "Refresh" button. The contents of the Inbox pane
// should always be current and always be actionable") there is no Refresh, and such a row leaves by itself, by a rule
// that keeps the one over it (StreamScreen.tsx, `sweep`): it stands for as long as a pointer rests on the list under
// it, where its going would move what the pointer is on, and it goes when no pointer does.
//
// A mouse rests on the first answer of the test's poll, which stands under dev-menu's question with another poll under
// it. hera takes the question: its row stands as a row of what was, and in every frame the control under the mouse is
// the same and no row has another box. It stands through his own answer where the mouse rests, at which his poll goes
// and the poll under it comes up (J100, J114), and through what that answer brings a moment later: the session's chat
// reads other words, in the box it had, over the mouse. Then the mouse leaves the list for the pane: the row of what
// was goes, the chat's row takes its own height, and no row over them moves.
test("aRowHeraTakesOverARestingMouseStandsThroughHisNextAnswerAndLeavesWhenTheMouseLeavesTheList", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "a mouse at rest: a finger's tap is the two cases of the tap, below");
  test.setTimeout(420_000);
  await answerMenuInThePane();
  const { page } = await pairIn(fresh, uniqueName("still"));
  await atTheListWithoutTheMenu(page);
  try {
    const chat = page.locator('[data-testid="row"][data-item][data-kind="chat"]').filter({ has: page.getByTestId("row-title").and(page.getByText("dev-prose", { exact: true })) });
    const menu = await menuComes(page);
    const mine = await pollComes(page, "dev-prose", "Keep the row that hera took where it stands?");
    const next = await pollComes(page, "dev-positron", "Is this the poll that comes up at his answer?");
    await saidTwice(page, [menu, mine, next]);
    // What the chat of his poll's session reads now, no pointer on the list: its row is in the box of these words.
    const said = (await chat.getByTestId("row-line").textContent()) ?? "";
    await expect(chat, "the chat's row before the mouse comes: held to no box").not.toHaveAttribute("data-held", "true");
    const answer = rowButton(rowOf(page, mine), "answer:A");
    await answer.scrollIntoViewIfNeeded();
    const at = await middleOf(answer);
    await page.mouse.move(at.x, at.y);
    await waitedOut(page, LIST_SETTLE_MS);
    const endPoint = await watchPoint(page, at.x, at.y), endRows = await watchRows(page);
    await answerMenuInThePane();
    const was = wasRow(page, menu);
    await expect(was, "the row of what was, over the mouse").toBeVisible({ timeout: ROW_WAIT_MS + 30_000 });
    await page.waitForTimeout(AFTER_MS);
    const point = await endPoint(), seen = await endRows();
    still(seen, "a row hera took over a mouse at rest");
    expect([seen.came, seen.stale[menu]], "nothing came, and the row says what became of its item").toEqual([[], "gone: No longer waiting"]);
    expect([point.changed, point.replaced, point.takes], "what changed under the mouse, the frames in which another element stood there, and whether it takes his press").toEqual([[], [], true]);
    // Nothing of it can be pressed: its own control and each option's button are disabled, and it is no item's row.
    expect(await was.locator("button, input").evaluateAll((all) => all.map((one) => (one as HTMLButtonElement).disabled)), "each control of the row of what was").not.toContain(false);
    await expect(rowOf(page, menu)).toHaveCount(0);
    // His own answer where the mouse rests: his poll goes at once, the poll under it comes up, and the row of what was, over them, stands.
    await page.mouse.click(at.x, at.y);
    await expect(rowOf(page, mine)).toHaveCount(0, { timeout: WRITE_WAIT_MS });
    await expect(was, "the row of what was, through his own answer under it").toHaveCount(1);
    // And what his answer brings a moment later moves no row: the session's chat says what he answered, in a line of
    // other words and often of another length, and its row keeps the box it had (src/ui/look/keptBox.ts). Until
    // 2026-12-03 the row grew by a line, four seconds after his press, and every row under it would have moved.
    await waitedOut(page, LIST_SETTLE_MS);
    const after = await watchRows(page);
    await expect(chat.getByTestId("row-line"), "the chat's row reads the session's later word").not.toHaveText(said, { timeout: ROW_WAIT_MS });
    await page.waitForTimeout(2_000);
    const later = await after();
    expect(later.moved, "what moved of any row after his answer").toEqual([]);
    // The row says that it keeps its box: by that, and by no chance of two lines of one length, it has not moved. It stands over the mouse.
    await expect(chat, "the chat's row says that it keeps its box").toHaveAttribute("data-held", "true");
    await expect(was, "the row of what was, the mouse still where it was").toHaveCount(1);
    // The mouse leaves the list: the row of what was goes and the rows under it come up; the chat's row takes the height of the words it reads
    // (the held box let go, the case of it below); and no row over the first of the two moves.
    const beside = await besideTheList(page, at.y);
    const endLeft = await watchRows(page);
    await page.mouse.move(beside.x, beside.y);
    await expect(was, "the row of what was, the mouse beside the list").toHaveCount(0, { timeout: 2_000 });
    await expect(chat, "the chat's row, the mouse beside the list").not.toHaveAttribute("data-held", "true", { timeout: 2_000 });
    await page.waitForTimeout(1_000);
    const left = await endLeft();
    const chatId = (await chat.getAttribute("data-item")) ?? "", chatAt = left.stood.indexOf(chatId);
    expect(movedOver(left, chatAt >= 0 && chatAt < left.stood.indexOf(menu) ? chatId : menu), "what moved of the rows over the chat's row and the row of what was").toEqual([]);
    expect(left.last, "the rows that stand, in their order").toEqual(left.stood.filter((id) => id !== menu));
    await answered(page, next);
  } finally {
    await answerMenuInThePane();
  }
});

// The other ways of the same rule (J147), each with a mouse. A row of what was that stands over a mouse at rest stands
// through a page that is put away and shown again, the mouse resting where it was: the first form of the rule let
// every such row go at the hiding, and another row stood under the mouse when the page came back. It goes
// when the mouse moves above it: what comes up is under the mouse then, and the row it is on stays. A row that another
// hand takes UNDER a mouse at rest never stands: it is gone at once, the rows under it come up, and the row under the
// mouse has not moved a pixel in any frame. And with the mouse beside the list, in the pane, it is gone at once too.
// In no frame of the last two is a row of what was drawn.
test("aRowOfWhatWasLeavesWhenTheMouseMovesAboveItAndARowTakenUnderOrBesideTheMouseLeavesAtOnce", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "a mouse at rest: a finger's tap is the two cases of the tap, below");
  test.setTimeout(480_000);
  await answerMenuInThePane();
  const { page } = await pairIn(fresh, uniqueName("still"));
  await atTheListWithoutTheMenu(page);
  try {
    // The mouse rests under the row hera takes, which stands; and then moves onto the row over it.
    const first = await menuComes(page);
    const mine = await pollComes(page, "dev-prose", "Does the row over this one leave when the mouse moves above it?");
    await saidTwice(page, [first, mine]);
    const answer = rowButton(rowOf(page, mine), "answer:A");
    await answer.scrollIntoViewIfNeeded();
    const under = await middleOf(answer);
    await page.mouse.move(under.x, under.y);
    await waitedOut(page, LIST_SETTLE_MS);
    await answerMenuInThePane();
    const was = wasRow(page, first);
    await expect(was, "the row of what was, over the mouse").toBeVisible({ timeout: ROW_WAIT_MS + 30_000 });
    await page.waitForTimeout(2_000);
    await expect(was, "the row of what was, two seconds on").toHaveCount(1);
    // The page is put away and shown again under the mouse at rest: the row of what was stands through both, and what is under the mouse is what was.
    let endPoint = await watchPoint(page, under.x, under.y), endRows = await watchRows(page);
    await setVisibility(page, "hidden");
    await page.waitForTimeout(2_000);
    await setVisibility(page, "visible");
    await page.waitForTimeout(AFTER_MS);
    let point = await endPoint(), seen = await endRows();
    // No row has another box, and the rows stand in their order: a Positron row reads its first line alone while its text is away, in the box it had.
    expect([seen.frames > 10, seen.moved, seen.last], "a page put away and shown again under a mouse at rest, a row of what was over it: what moved, and the rows at the end").toEqual([true, [], seen.stood]);
    expect([seen.came, seen.stale[first]], "nothing came, and the row of what was says what it said").toEqual([[], "gone: No longer waiting"]);
    expect([point.changed, point.replaced, point.takes], "what changed under the mouse through the hiding, the frames in which another element stood there, and whether it takes his press").toEqual([[], [], true]);
    const rows = await order(page), place = rows.indexOf("was " + first);
    expect(place, "the place of the row of what was, with a row over it").toBeGreaterThan(0);
    const box = await page.locator('[data-testid="stream"] [data-testid="row"]').nth(place - 1).boundingBox();
    if (box === null) throw new Error("the row over the row of what was has no box");
    const over = { x: box.x + ROW_START.x, y: box.y + ROW_START.y };
    endPoint = await watchPoint(page, over.x, over.y);
    endRows = await watchRows(page);
    await page.mouse.move(over.x, over.y);
    await expect(was, "the row of what was, the mouse above it").toHaveCount(0, { timeout: 2_000 });
    await page.waitForTimeout(1_000);
    point = await endPoint();
    seen = await endRows();
    // The row's own control stands there in every frame, the same element: its words are the row's, with its age, which a minute's turn may change.
    expect([point.stood.startsWith("row " + (rows[place - 1] ?? "") + " | row-open "), point.replaced], "whether the control of the row over it stood where the mouse came to rest, and the frames in which another element stood there").toEqual([true, []]);
    expect(movedOver(seen, first), "what moved of the rows over it").toEqual([]);
    expect(seen.last, "the rows that stand, in their order").toEqual(seen.stood.filter((id) => id !== first));

    // The mouse rests on his poll, and hera takes a row under it, which has a row under it: gone at once.
    await answer.scrollIntoViewIfNeeded();
    const above = await middleOf(answer);
    await page.mouse.move(above.x, above.y);
    const second = await menuComes(page, first);
    const next = await pollComes(page, "dev-positron", "Is this the poll that comes up under the mouse's row?");
    await saidTwice(page, [mine, second, next]);
    endPoint = await watchPoint(page, above.x, above.y);
    endRows = await watchRows(page);
    await answerMenuInThePane();
    await expect(rowOf(page, second), "the row hera took, under the mouse").toHaveCount(0, { timeout: ROW_WAIT_MS + 30_000 });
    await expect(wasRow(page, second), "a row of what was, under the mouse").toHaveCount(0);
    await page.waitForTimeout(2_000);
    point = await endPoint();
    seen = await endRows();
    expect([point.changed, point.replaced], "what changed under the mouse, and the frames in which another element stood there").toEqual([[], []]);
    // It waits, as every row does for the settle time after a row left the list or a row's text came, and then takes his press where it stood.
    await expect(answer, "his poll's first answer, under the mouse").toBeEnabled({ timeout: 5_000 });
    expect(await middleOf(answer), "where his poll's first answer stands").toEqual(above);
    expect(movedOver(seen, second), "what moved of the rows over it, the mouse's own among them").toEqual([]);
    expect(seen.last, "the rows that stand, in their order").toEqual(seen.stood.filter((id) => id !== second));
    expect(seen.wasFrames[second] ?? 0, "the frames in which the row hera took was drawn as a row of what was").toBe(0);

    // The mouse rests beside the list, and his poll's session moves on: hera takes the poll, which has a row under it. Gone at once.
    const beside = await besideTheList(page, above.y);
    await page.mouse.move(beside.x, beside.y);
    await page.waitForTimeout(500);
    endPoint = await watchPoint(page, beside.x, beside.y);
    endRows = await watchRows(page);
    later("dev-prose", "Never mind.", { unposted: true });
    scan();
    await expect(rowOf(page, mine), "the row hera took, the mouse beside the list").toHaveCount(0, { timeout: ROW_WAIT_MS + 30_000 });
    await page.waitForTimeout(2_000);
    point = await endPoint();
    seen = await endRows();
    await expect(page.locator('[data-testid="stream"] [data-testid="row"][data-was]'), "the rows of what was, the mouse beside the list").toHaveCount(0);
    expect([point.changed, point.replaced], "what changed under the mouse, beside the list").toEqual([[], []]);
    expect(Object.values(seen.wasFrames).reduce((sum, frames) => sum + frames, 0), "the frames in which a row of what was was drawn").toBe(0);
    await answered(page, next);
  } finally {
    await answerMenuInThePane();
  }
});

// The held box, let go by the same rule and in the same pass (the lead's ruling of 2026-12-04, on J147: "A row cut to
// a box it has outgrown for as long as he sits at the list is not current"). A row that offers no answer and reads
// otherwise than it stood kept the box it had until the list was opened anew (src/ui/look/keptBox.ts), so that no row
// under it moved; beside the list nothing of his opens it anew. It takes the height of what it reads now where that
// moves nothing a pointer rests on: wholly under a pointer at rest, or with none on the list; and it stands in the
// box it had while a pointer is on it or under it, until that pointer leaves.
//
// The row is the chat of dev-prose, which after his answer to that session's poll says `waiting on agent` on a line
// of its own under its words, for the seconds the session takes, and is a line taller for it. First with the mouse
// OVER it: the list is opened on a poll of that session among the questions, over the chats, and he answers it where the
// mouse rests. The chat's row is a line taller at once, in no frame held to the box it had, and nothing over it, the
// row under the mouse among that, has another box; and it is as it was once the session has said its word. Then with
// the mouse UNDER it: a second poll comes while the list is shown, near its end, and he answers that one where the
// mouse rests. The chat's row stands in the box it had, the line cut, and no row over the mouse has another box in
// any frame; and when the mouse leaves the list the row is a line taller at once.
test("aRowThatReadsOtherwiseTakesItsOwnHeightUnderAMouseAtRestAndKeepsItsBoxOverOneUntilItLeaves", async ({ fresh }) => {
  test.setTimeout(420_000);
  // How long the session's line of its own has to come after his answer, and to go again.
  const SAID_MS = 30_000;
  await answerMenuInThePane();
  openForm("dev-menu");
  const { page } = await pairIn(fresh, uniqueName("still"));
  await atTheList(page);
  try {
    const chat = page.locator('[data-testid="row"][data-item][data-kind="chat"]').filter({ has: page.getByTestId("row-title").and(page.getByText("dev-prose", { exact: true })) });
    const height = async (): Promise<number> => Math.round(((await chat.boundingBox())?.height ?? 0) * 10) / 10;
    const said = chat.getByTestId("row-dim");
    // The session says a word, by which its chat is a row of the list whatever the cases before this one left of it, and then asks its poll; and
    // the list is opened anew, sorted: the poll among the questions, over the chats.
    later("dev-prose", "Which box is this row's, as the list is opened?", { unposted: true });
    scan();
    await expect(chat.getByTestId("row-line"), "the chat's row reads the session's word").toContainText("as the list is opened", { timeout: ROW_WAIT_MS });
    const over = await pollComes(page, "dev-prose", "Does the chat's row under the mouse take its own height?");
    await page.waitForTimeout(SECOND_WORD_MS);
    await openListAnew(page);
    await expect(rowButton(rowOf(page, over), "answer:A")).toBeVisible({ timeout: ROW_WAIT_MS });
    await expect(chat, "the chat's row before his answer: one row, held to no box, saying nothing of its own").toHaveCount(1);
    await expect(chat).not.toHaveAttribute("data-held", "true");
    await expect(said).toHaveCount(0);
    const id = (await chat.getAttribute("data-item")) ?? "", one = await height();

    // The mouse over the chat's row: his poll stands among the questions, over the chats, and he answers it where the mouse rests.
    const rows = await order(page);
    expect([rows.indexOf(over) >= 0, rows.indexOf(over) < rows.indexOf(id)], "his poll stands over the chat's row, in " + JSON.stringify(rows)).toEqual([true, true]);
    let answer = rowButton(rowOf(page, over), "answer:A");
    await answer.scrollIntoViewIfNeeded();
    let at = await middleOf(answer);
    await page.mouse.move(at.x, at.y);
    await waitedOut(page, LIST_SETTLE_MS);
    await page.mouse.click(at.x, at.y);
    await expect(rowOf(page, over)).toHaveCount(0, { timeout: WRITE_WAIT_MS });
    // His poll is gone and the rows under it have closed up (J114): from here the mouse rests, over the chat's row.
    await waitedOut(page, LIST_SETTLE_MS + 300);
    expect((await chat.boundingBox())?.y ?? 0, "where the chat's row stands, under the mouse at " + String(at.y)).toBeGreaterThan(at.y);
    const endPoint = await watchPoint(page, at.x, at.y);
    let endRows = await watchRows(page);
    await expect(said, "the session's own line, under the mouse").toHaveText("waiting on agent", { timeout: SAID_MS });
    const two = await height();
    // And once the session has said its word the row is as tall as its words again, under the mouse still.
    await expect(said, "the session's own line, once it has said its word").toHaveCount(0, { timeout: SAID_MS });
    await page.waitForTimeout(1_000);
    const point = await endPoint();
    let seen = await endRows();
    expect(two, "how tall the chat's row is under the mouse with the session's line, from " + String(one)).toBeGreaterThan(one + 8);
    expect([await height(), seen.heldFrames[id] ?? 0], "how tall the chat's row is once the line has gone, and the frames in which it was held to a box").toEqual([one, 0]);
    expect([movedOver(seen, id), point.replaced], "what moved of the rows over the chat's row, and the frames in which another element stood under the mouse").toEqual([[], []]);
    await leaveTheList(page);

    // The mouse under the chat's row: a second poll comes at the list's end, with another under it, which comes up under the mouse at his
    // answer and keeps the mouse on the list; and he answers his where the mouse rests.
    // The session says a word before it asks again, as before the first: its chat is a row of the list while its question stands.
    later("dev-prose", "And which box is this row's now?", { unposted: true });
    scan();
    await expect(chat.getByTestId("row-line"), "the chat's row reads the session's word").toContainText("which box is this row's now", { timeout: ROW_WAIT_MS });
    const under = await pollComes(page, "dev-prose", "Does the chat's row over the mouse keep its box?");
    const next = await pollComes(page, "dev-positron", "Is this the poll the mouse rests on once his is answered?");
    await saidTwice(page, [under, next]);
    await expect(chat, "the chat's row before his second answer").toHaveCount(1);
    await expect(chat).not.toHaveAttribute("data-held", "true");
    await expect(said).toHaveCount(0);
    expect(await height(), "how tall the chat's row is before his second answer").toBe(one);
    answer = rowButton(rowOf(page, under), "answer:A");
    await answer.scrollIntoViewIfNeeded();
    at = await middleOf(answer);
    expect(at.y, "the mouse's height, under the chat's row").toBeGreaterThan(((await chat.boundingBox())?.y ?? 0) + one);
    await page.mouse.move(at.x, at.y);
    await waitedOut(page, LIST_SETTLE_MS);
    endRows = await watchRows(page);
    await page.mouse.click(at.x, at.y);
    await expect(rowOf(page, under)).toHaveCount(0, { timeout: WRITE_WAIT_MS });
    // The session's line comes: the row says that it keeps its box, and is as tall as it was, the line cut.
    await expect(chat, "the chat's row, the session's line having come over the mouse").toHaveAttribute("data-held", "true", { timeout: SAID_MS });
    await expect(said, "the session's own line, in the page").toHaveText("waiting on agent");
    seen = await endRows();
    expect([await height(), movedOver(seen, under)], "how tall the chat's row is over the mouse, and what moved of the rows over his poll").toEqual([one, []]);
    // The mouse leaves the list: the row is a line taller, and no row over it moves.
    endRows = await watchRows(page);
    await leaveTheList(page);
    await expect(chat, "the chat's row, the mouse off the list").not.toHaveAttribute("data-held", "true", { timeout: 2_000 });
    const grown = await height();
    seen = await endRows();
    expect(grown, "how tall the chat's row is once the mouse has left the list").toBe(two);
    expect(movedOver(seen, id), "what moved of the rows over the chat's row").toEqual([]);
    await answered(page, next);
  } finally {
    await answerMenuInThePane();
  }
});

// The same rule under a finger (J147). A finger rests nowhere: what the page knows of it is where it last tapped, and
// he works down the list with a still hand, a tap every half second. So for three seconds after his tap (AIM_MS of
// StreamScreen.tsx) the list holds that a finger is over that place, and a row that another hand takes ABOVE it
// stands, as over a mouse at rest; then it goes, and the row that comes up to the place takes no tap for the rest
// time (REST_MS of src/core/stream/stillness.ts, 600 ms), as any row that another hand brought up: its answers are
// drawn waiting for the settle time, 300 ms, and a tap is refused until the 600 are over (the case of the tap at
// 400 ms is aTapOnARowThatCameUpByAnotherHandsDoingIsHeldForTheRestTime). dev-menu's question and two polls of the test's come
// while the list is shown, and are its last rows, in that order. hera takes the question while the page's stream is
// held (support/still.ts), so that her word comes at the test's moment: he answers the first poll by a tap, the
// second comes up under his finger, and then the page hears of the question. Its row stands as a row of what was
// until three seconds after his finger lifted, and nothing under it moves meanwhile; it goes then, and a tap at the
// second poll's first answer inside the settle time finds it waiting and sends nothing; one after the rest time answers the poll.
interface Tapped { menu: string; first: string; second: string; sent: string[] }
interface Swept { lift: number; wasFirst: number | null; goneAt: number | null; tops: number[]; downs: [number, string][]; scrolls: number[]; x: number; y: number }
const SWEPT = "__stillSwept";
async function tappedUnderARowHeraTook(page: Page): Promise<Tapped> {
  const sent: string[] = [];
  page.on("request", (request) => {
    const found = /\/v1\/items\/([^/]+)\/answer$/.exec(new URL(request.url()).pathname);
    if (request.method() === "POST" && found !== null) sent.push(decodeURIComponent(found[1] ?? ""));
  });
  // A list longer than his screen, scrolled to its end: twelve notices stand over what comes.
  await longStream(page, 12);
  await atTheListWithoutTheMenu(page);
  const menu = await menuComes(page);
  const first = await pollComes(page, "dev-prose", "Is this the poll he answers by his tap, under the row hera takes?");
  const second = await pollComes(page, "dev-positron", "Is this the poll that stands under his finger then?");
  await saidTwice(page, [menu, first, second]);
  // Both polls on his screen, each with its answers: the second is a Positron item's, whose text the page reads once its row is there.
  await rowButton(rowOf(page, first), "answer:A").scrollIntoViewIfNeeded();
  await rowOf(page, second).scrollIntoViewIfNeeded();
  await expect(rowButton(rowOf(page, second), "answer:A")).toBeVisible({ timeout: ROW_WAIT_MS });
  await rowButton(rowOf(page, second), "answer:A").scrollIntoViewIfNeeded();
  await expect(rowButton(rowOf(page, first), "answer:A"), "the first poll's answer, on his screen").toBeInViewport();
  await expect(rowButton(rowOf(page, second), "answer:A"), "the second poll's answer, on his screen").toBeInViewport();
  await waitedOut(page, LIST_SETTLE_MS + 700);
  // In the page: each finger as it lifts and as it comes down, with what stood under it; and at every frame whether
  // the question's row of what was is drawn, and where the second poll's row stands while it is.
  await page.evaluate(([name, id, poll]) => {
    const seen: Swept = { lift: 0, wasFirst: null, goneAt: null, tops: [], downs: [], scrolls: [], x: 0, y: 0 };
    Reflect.set(window, String(name), seen);
    document.addEventListener("scroll", () => seen.scrolls.push(performance.now()), { capture: true });
    window.addEventListener("pointerup", () => {
      if (seen.lift === 0) seen.lift = performance.now();
    }, { capture: true });
    window.addEventListener("pointerdown", (event) => {
      const control = document.elementFromPoint(event.clientX, event.clientY)?.closest("button") ?? null, row = control?.closest('[data-testid="row"]') ?? null;
      seen.downs.push([performance.now(), (row?.getAttribute("data-item") ?? "no row") + " " + (control?.getAttribute("data-action") ?? "no control") + (control !== null && control.disabled ? " disabled" : "")]);
    }, { capture: true });
    const read = (): void => {
      const was = document.querySelector('[data-testid="row"][data-was="' + String(id) + '"]'), now = performance.now();
      const answer = document.querySelector('[data-testid="row"][data-item="' + String(poll) + '"] [data-action="answer:A"]')?.getBoundingClientRect() ?? null;
      if (was !== null) {
        seen.wasFirst ??= now;
        const top = Math.round((answer?.top ?? -1) * 10) / 10;
        if (!seen.tops.includes(top)) seen.tops.push(top);
      } else if (seen.wasFirst !== null && seen.goneAt === null) {
        seen.goneAt = now;
        seen.x = answer === null ? 0 : answer.left + answer.width / 2;
        seen.y = answer === null ? 0 : answer.top + answer.height / 2;
      }
      if (seen.goneAt === null) requestAnimationFrame(read);
    };
    requestAnimationFrame(read);
  }, [SWEPT, menu, second] as const);
  // hera takes the question, and the page does not hear of it yet.
  await holdTheStream(page);
  await answerMenuInThePane();
  await expect.poll(async () => (await heldOnTheStream(page)).split("\n\n").some((said) => said.includes('"id":"' + menu + '"') && said.includes('"state":"resolved_elsewhere"')),
    { message: "hera's word that the question was answered elsewhere, kept from the page", timeout: 30_000 }).toBe(true);
  await page.waitForTimeout(500);
  await expect(rowOf(page, menu), "the question's row, the page not having heard").toHaveCount(1);
  // His tap: his answer to the first poll, which goes at once; the second comes up under his finger.
  const at = await middleOf(rowButton(rowOf(page, first), "answer:A"));
  await page.touchscreen.tap(at.x, at.y);
  await expect(rowOf(page, first)).toHaveCount(0, { timeout: WRITE_WAIT_MS });
  await waitedOut(page, LIST_SETTLE_MS);
  // The page hears that hera took the question, over his finger.
  await letTheStreamGo(page);
  await expect.poll(async () => ((await swept(page)).wasFirst === null ? JSON.stringify({ ...(await swept(page)), rows: (await order(page)).slice(-4) }) : "drawn"),
    { message: "the row of what was, over his tap: drawn, or what the page saw instead", timeout: 2_000 }).toBe("drawn");
  return { menu, first, second, sent };
}
const swept = (page: Page): Promise<Swept> => page.evaluate((name) => Reflect.get(window, name) as Swept, SWEPT);

test("aRowHeraTakesOverHisTapStandsThreeSecondsAndATapOnTheRowThatComesUpThenIsHeldForTheRestTime", async ({ fresh }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "a finger's tap: a mouse at rest is the two cases before this one");
  test.setTimeout(300_000);
  const AIM_MS = 3_000, REST_MS = 600;
  await answerMenuInThePane();
  await streamsCanBeHeld(fresh);
  try {
    const { page } = await pairIn(fresh, uniqueName("still"));
    const { menu, first, second, sent } = await tappedUnderARowHeraTook(page);
    // It goes three seconds after his finger lifted, by itself; the second poll's first answer is tapped where it then stands, at once.
    await page.waitForFunction((name) => (Reflect.get(window, name) as Swept).goneAt !== null, SWEPT, { timeout: AIM_MS + 5_000, polling: "raf" });
    const gone = await swept(page);
    await page.touchscreen.tap(gone.x, gone.y);
    await page.waitForTimeout(REST_MS + 100);
    await page.touchscreen.tap(gone.x, gone.y);
    await expect(rowOf(page, second)).toHaveCount(0, { timeout: WRITE_WAIT_MS });
    const seen = await swept(page);
    const stood = Math.round((seen.goneAt ?? 0) - seen.lift), early = Math.round((seen.downs[1]?.[0] ?? 0) - (seen.goneAt ?? 0)), late = Math.round((seen.downs[2]?.[0] ?? 0) - (seen.goneAt ?? 0));
    expect(seen.downs[0]?.[1], "what his first tap landed on").toBe(first + " answer:A");
    expect(seen.tops, "where the second poll's first answer stood while the row of what was did: one place").toHaveLength(1);
    expect(stood, "how long after his finger lifted the row of what was went, of " + JSON.stringify({ wasFirst: Math.round((seen.wasFirst ?? 0) - seen.lift) })).toBeGreaterThanOrEqual(AIM_MS - 50);
    expect(stood, "how long after his finger lifted the row of what was went").toBeLessThan(AIM_MS + 1_000);
    expect(seen.y, "the middle of the second poll's first answer once the row over it went: it came up, from a top of " + String(seen.tops[0])).toBeLessThan(seen.tops[0] ?? 0);
    test.skip(early >= LIST_SETTLE_MS - 40, "the tap came " + String(early) + " ms after the row went: this machine cannot tap inside the settle time now");
    expect([seen.downs[1]?.[1], seen.downs[2]?.[1]], "what the tap " + String(early) + " ms after the row went landed on, and what the one " + String(late) + " ms after it, past the rest time, landed on")
      .toEqual([second + " answer:A disabled", second + " answer:A"]);
    expect(late, "ms from the row's going to the tap that answered").toBeGreaterThanOrEqual(REST_MS);
    await expect.poll(() => sent, { message: "what was sent: his answer to each poll, once", timeout: WRITE_WAIT_MS }).toEqual([first, second]);
    await expect(wasRow(page, menu)).toHaveCount(0);
  } finally {
    await answerMenuInThePane();
  }
});

// And a scroll of his ends the three seconds: a finger that scrolls the list has moved on from where it tapped, and
// what it brings under itself is his own doing. The same list and the same tap, and then his finger scrolls the list,
// well inside the three seconds: the row of what was is gone at once. The list had scrolled before that by no finger:
// it is scrolled to its end, and the row his tap took let the engine bring the scroller back. That scroll is none of
// his, and the row of what was stood through it, in both cases.
test("aRowHeraTakesOverHisTapLeavesWhenHeScrollsTheList", async ({ fresh }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "a finger's tap: a mouse at rest is the two cases before these");
  test.setTimeout(300_000);
  const AIM_MS = 3_000;
  await answerMenuInThePane();
  await streamsCanBeHeld(fresh);
  try {
    const { page } = await pairIn(fresh, uniqueName("still"));
    const { menu, second } = await tappedUnderARowHeraTook(page);
    // His finger scrolls the list, as the engine tells the page of it: the touch comes down and moves, the engine takes it for a pan and cancels it, and the list scrolls.
    const finger = { pointerId: 33, pointerType: "touch", isPrimary: true }, row = rowOf(page, second).getByTestId("row-open"), on = await middleOf(row);
    await row.dispatchEvent("pointerdown", { ...finger, clientX: on.x, clientY: on.y });
    await row.dispatchEvent("pointermove", { ...finger, clientX: on.x, clientY: on.y + 12 });
    await row.dispatchEvent("pointercancel", { ...finger, clientX: on.x, clientY: on.y + 12 });
    const scrolled = await page.getByTestId("stream").evaluate((root) => {
      const scroller = root.closest(".scroll");
      if (scroller === null) return null;
      const before = scroller.scrollTop;
      scroller.scrollBy(0, -24);
      return before - scroller.scrollTop;
    });
    expect(scrolled, "how far the list was scrolled").toBeGreaterThan(0);
    await page.waitForFunction((name) => (Reflect.get(window, name) as Swept).goneAt !== null, SWEPT, { timeout: AIM_MS + 5_000, polling: "raf" });
    const seen = await swept(page), stood = Math.round((seen.goneAt ?? 0) - seen.lift);
    test.skip(stood >= AIM_MS - 300, "the scroll came " + String(stood) + " ms after his finger lifted: this machine cannot scroll inside the three seconds now");
    await expect(wasRow(page, menu), "the row of what was, the list scrolled").toHaveCount(0);
    await answered(page, second);
  } finally {
    await answerMenuInThePane();
  }
});

// A question that changes where it stands: the first step of dev-menu's form answered at its terminal, so that the
// item asks its second question under the same id. Until 2026-12-03 the row read the new question where it stood, its
// answers relabelled under his finger. It stands now as it was, inert, saying that it changed; and the item's row,
// with the new words and the new answers, is at the end. Since J147 a row of what was stands only where a pointer
// rests on the list, on it or under it (the cases above): a mouse rests on the question's own row here, as his does
// on the question he reads.
test("aQuestionThatChangesLeavesItsRowAsItWasAndItsNewFormAtTheEnd", async ({ fresh }) => {
  test.setTimeout(240_000);
  await answerMenuInThePane();
  menuOf("form");
  try {
    const { page } = await pairIn(fresh, uniqueName("still"));
    await atTheList(page);
    const menu = question(page, "dev-menu"), id = (await menu.getAttribute("data-item")) ?? "";
    const first = (await menu.getByTestId("row-line").textContent()) ?? "";
    await menu.scrollIntoViewIfNeeded();
    const box = await menu.boundingBox();
    if (box === null) throw new Error("the question's row has no box");
    await page.mouse.move(box.x + ROW_START.x, box.y + ROW_START.y);
    await waitedOut(page, LIST_SETTLE_MS);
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
// otherwise, but another Positron item's, whose text is away as this one's is.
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
  // out of view, where the page reads no text for it: a list opened anew sorts it into the questions, the newest of
  // them and so the first, once hera has said both of its revisions.
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  await page.waitForTimeout(SECOND_WORD_MS);
  await row.scrollIntoViewIfNeeded();
  await expect(rowButton(row, "answer:A")).toBeVisible({ timeout: ROW_WAIT_MS });
  await openListAnew(page);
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
  // Another Positron item's row, as the chat of a session whose poll a case before this one answered, reads its first line alone meanwhile too.
  const away = /: its words \[(Positron item \| \] -> \[.*|.*\] -> \[Positron item \| )\]$/;
  expect(seen.changed.filter((line) => !line.includes("the row of " + id + ": its ") && !away.test(line)), "what changed of any row but a Positron row whose text was away").toEqual([]);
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

// A row another hand takes OVER a mouse at rest while the page is put away. The page's hiding is no leaving of his:
// the mouse rests where it rested, and when the page is shown again the row over it stands, as a row of what was,
// and what stood under the mouse stands there still. A session's question is asked anew while the page is hidden:
// hera takes the one that stood over the mouse's row, and the new one comes at the list's end. Needs no case before
// it: the resting pointer's case above went red on this only where a case before it had left a question standing.
test("aRowHeraTakesOverARestingMouseWhileThePageIsPutAwayStandsWhenThePageIsShownAgain", async ({ fresh }) => {
  test.setTimeout(240_000);
  await answerMenuInThePane();
  const { page } = await pairIn(fresh, uniqueName("still"));
  await atTheListWithoutTheMenu(page);
  const over = await pollComes(page, "dev-positron", "Is this the question that is asked anew while the page is put away?");
  const asked = await pollComes(page, "dev-prose", "Does the answer under the mouse stay there when the page is shown again?");
  await saidTwice(page, [over, asked]);
  const answer = rowButton(rowOf(page, asked), "answer:A");
  await answer.scrollIntoViewIfNeeded();
  await expect(answer).toBeVisible({ timeout: ROW_WAIT_MS });
  const at = await middleOf(answer);
  await page.mouse.move(at.x, at.y);
  await waitedOut(page, LIST_SETTLE_MS);
  const end = await watchPoint(page, at.x, at.y);
  // The page is put away, and dev-positron's question is asked anew: hera takes the one that stood.
  await setVisibility(page, "hidden");
  const anew = "ask:" + declare("dev-positron", ["--ask", "Did this question take the other's place while the page was put away?", ...KEEP_OR_NOT]);
  scan();
  await page.waitForTimeout(SECOND_WORD_MS);
  await setVisibility(page, "visible");
  await expect(rowOf(page, anew), "the question asked anew, at the list's end").toBeVisible({ timeout: ROW_WAIT_MS });
  await page.waitForTimeout(AFTER_MS);
  const seen = await end();
  expect(seen.frames, "the frames read").toBeGreaterThan(100);
  expect(seen.stood, "what stood under the mouse").toContain("row " + asked + " | row-action answer:A | ");
  expect([seen.changed, seen.replaced], "what changed under the mouse, and the frames in which another element stood there").toEqual([[], []]);
  expect((await order(page)).slice(-3), "the list's last rows: the row of what was over the mouse, the row under it, and what came").toEqual(["was " + over, asked, anew]);
  // His own press there answers the row that stood there, and no other.
  await page.mouse.click(at.x, at.y);
  await expect(rowOf(page, asked)).toHaveCount(0, { timeout: WRITE_WAIT_MS });
  await expect(rowOf(page, anew)).toHaveCount(1);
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
  // In the page: each press as it comes down, with its time and the row and control under it. The page is loaded anew for each pair of taps, and is told again then.
  const listen = (): Promise<void> => page.evaluate(() => {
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
    await openListAnew(page);
    await listen();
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
