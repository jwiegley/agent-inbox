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
import { fixture } from "../test/support/node";
import { expect, measured, pairIn, test } from "./fixtures";
import { proseAsItBegan } from "./support/began";
import { digestOf, objectOf } from "./support/digest";
import { answerDialogInThePane, answerMenuInThePane, declare, later, openForm, pauseLoop, resumeLoop, scan, settleMenu, STRICT } from "./support/fleet";
import { chatRow, openChat } from "./support/chat";
import { uniqueName } from "./support/gateway";
import { aPollThatChanges, goOffline, goOnline, join, LIST_SETTLE_MS, listedIds, longStream, middleOf, nextOf, open, openListAnew, openStream, option, pressAtRest, question, ROW_START, ROW_WAIT_MS, rowButton, rowOf, SECOND_WORD_MS, sectionOf, SETTLE_MS, setVisibility, takeCutLines, takeSelectReports, waitedOut,
  WRITE_WAIT_MS } from "./support/page";
import { heldOnTheStream, holdTheStream, letTheStreamGo, movedOver, streamsCanBeHeld, watchPanel, watchPoint, watchRows } from "./support/still";
import type { Watched } from "./support/still";

// A routine poll of the test's own.
const KEEP_OR_NOT: readonly string[] = ["--option", "A|Keep", "--option", "B|Let go", "--blocking"];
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

// What an engine tells the page of a mouse that the test did not move. The test's mouse has come to rest at `at`, and
// from now on the test moves it nowhere: every word of an engine's that puts the mouse elsewhere, or nowhere on the
// page, is kept, in a line: the event and what it was told to, its time, its relatedTarget, the point the engine
// gives beside the point the test's mouse rests at, and whether the list reads as hovered. What an engine says of a
// mouse that stays where it is, a leave for the cover of a page that is put away among it, is told at that point,
// and is not kept.
//
// The list takes such a word as it must. Told that the mouse went to nothing of the page, or to a point outside
// what the list shows, the engine says that the mouse is over the list no more (`leftByHisHand` of
// src/core/stream/pointers.ts): no pointer rests on the list from then on, every row of what was is let go, the ones
// over where the mouse was among them, the rows under them come up, and a row that another hand takes afterwards
// leaves at once wherever it stands. Told of the mouse at another height of the list, it rests there. That is the
// list's rule for a mouse that moved, and right by design. So a case whose mouse the test never moves reads no such
// word; where it reads one, the engine moved the mouse and not the test, the case fails on that line, which names
// what the engine said, and what stood at the test's point afterwards is no doing of the list's.
//
// A case installs it at each place it brings the mouse to rest (`movedByNoTest`), reads it before its own assertions
// of that rest, and lets it go before the test moves the mouse itself (`restsNoMore`). And a case that fails at any
// line while its mouse rests, at a wait among them, says an engine's move first where one was kept
// (`namingAnEnginesMove`): the rows that an engine's move lets go are what the case's own lines then read as a fault.
//
// Three runs met it on 2026-12-19, all in `webkit-desktop` and none in another project (audit-60c's finding 1, in
// `aRowOfWhatWasLeavesWhenTheMouseMovesAboveItAndARowTakenUnderOrBesideTheMouseLeavesAtOnce`; the gate of merge-52
// and a run of the case alone, in `whatStandsUnderARestingPointerIsChangedByNoHandButHis`): the rows of what was
// over the mouse at rest went at one instant, a row taken at the mouse's point after that went at once too, and
// another question's answer came to stand at the test's point. None of the three kept a word of the engine's. What
// is known of each, by the machine's power log (`pmset -g log`) and the runs' own times:
// - the third fell at the start of a remote-desktop session (Jump Desktop) to the machine the suite ran on, 12:55:02,
//   when its display turned on and a virtual display was made, and the cause was seen beside it. Playwright's WebKit
//   keeps a window of the system's for a headless page, off the screens (at -10000,-10180), where the other two
//   engines keep none; and at 12:55:04 another page, which did nothing, with Playwright's mouse at rest at 46,271,
//   read its window moved onto the screens (80,2564 and then 0,30) and, in the same half second, `pointerout` of the
//   button under the mouse at 600,77, screen 600,107: the engine had read the pointer anew for the moved window, and
//   that is the machine's own pointer and not the test's;
// - the second fell at such a start too, 12:30:16, its rows going within a quarter of a minute of it by the run's own
//   durations; no page read the engine then, and its cause is taken to be the same;
// - the first fell DURING such a session and not at its start: the session began at 10:22:41, the case twenty
//   seconds later, in a new page, and its rows went at about 10:24 (the row that came reads `re-read 10:24`), more
//   than a minute in, with no line of the display or of the session in the log at that minute; the session ended at
//   10:26:48. Its cause is inferred, and not shown: what within a session, besides its start, moves the pointer of
//   such a window is not known.
// With the test itself moving the mouse off the window at that point of the first case, the failing line comes to
// the letter, with CC-217's code and at e5a2d99a, before it: so each run is what an engine's move makes, whatever
// made the engine move. A failure of one of these cases in `webkit-desktop` is the engine's where this recorder's
// line says so, and by that line alone. The machine's log for that minute, a line `Display is turned on`, is looked
// at beside it; a run that fails with no recorder's line is not the machine's for having fallen within a session.
const MOUSE_MOVED = "__stillMouseMoved";
async function movedByNoTest(page: Page, at: { x: number; y: number }): Promise<() => Promise<string[]>> {
  await page.evaluate(({ kept, rests }) => {
    const told: string[] = [];
    Reflect.set(window, kept, told);
    const root = document.querySelector('[data-testid="stream"]');
    const named = (one: EventTarget | null): string => (one === root ? "the list" : one instanceof Element ? one.tagName.toLowerCase() + (one.getAttribute("data-testid") === null ? "" : "[" + String(one.getAttribute("data-testid")) + "]") : "null");
    const heard = (event: PointerEvent): void => {
      const elsewhere = Math.abs(event.clientX - rests.x) > 2 || Math.abs(event.clientY - rests.y) > 2;
      // Gone to nothing of the page: a leave or an out that names nothing it went to, wherever the engine says the mouse is.
      const gone = event.relatedTarget === null && (event.type === "pointerleave" || event.type === "pointerout");
      if (Reflect.get(window, kept) !== told || event.pointerType !== "mouse" || told.length >= 12 || !(elsewhere || gone)) return;
      if (event.type === "pointerleave" && event.target !== root) return;
      told.push(event.type + " of " + named(event.target) + " at " + new Date().toISOString().slice(11, 23) + "Z, relatedTarget " + named(event.relatedTarget) + ", at " + String(Math.round(event.clientX)) + ","
        + String(Math.round(event.clientY)) + " (the test's mouse rests at " + String(Math.round(rests.x)) + "," + String(Math.round(rests.y)) + "), :hover " + String(root?.matches(":hover") ?? null));
    };
    for (const type of ["pointerleave", "pointerout", "pointerover", "pointermove"] as const) window.addEventListener(type, heard, { capture: true });
  }, { kept: MOUSE_MOVED, rests: at });
  const read = (): Promise<string[]> => page.evaluate((kept) => [...((Reflect.get(window, kept) as string[] | null) ?? [])], MOUSE_MOVED);
  RESTING.set(page, read);
  return read;
}
// The recorder of each page whose mouse the test has brought to rest.
const RESTING = new WeakMap<Page, () => Promise<string[]>>();
// The test is about to move the mouse itself: what the window hears from here on is the test's own, and is kept by no recorder.
async function restsNoMore(page: Page): Promise<void> {
  RESTING.delete(page);
  await page.evaluate((kept) => { Reflect.set(window, kept, null); }, MOUSE_MOVED);
}
// What a case that failed while its mouse rested fails with: the engine's own move of the mouse first, where one was kept, and then what
// the case itself read; the fault as it is where none was, or where the page can be asked no more.
async function namingAnEnginesMove(page: Page, fault: unknown): Promise<unknown> {
  const read = RESTING.get(page), said = fault instanceof Error ? fault.message : String(fault);
  if (read === undefined || said.includes(NO_MOUSE_MOVED)) return fault;
  const told = await read().catch((): string[] => []);
  if (told.length === 0) return fault;
  return new Error(NO_MOUSE_MOVED + ":\n  " + told.join("\n  ") + "\nand the case then failed with:\n" + said, { cause: fault });
}
// What a case says of such a word: none was told.
const NO_MOUSE_MOVED = "what an engine told the page of the mouse, which the test left at rest and never moved (an engine's own move of the mouse, as at the start of a remote-desktop session to the machine, and no fault of the list's: see movedByNoTest)";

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
// and the poll under it comes up (J100, J114), and through what that answer brings a moment later. Then the mouse
// leaves the list for the pane: the row of what was goes, and no row over it moves.
//
// The case reads the chat of his poll's session, dev-prose's, as a row that stands beside that poll and reads the
// session's later word after his answer. That is the fleet as it begins, and not as this case leaves it: the chat
// of a session that has answered him reads its reply, and the session's next declared poll takes such a chat out of
// the stream (the contracts' C8.12), so that the case found no chat's row once it, or any case that answers a poll
// of dev-prose, had run before it in the run (seen 2026-12-18: three of four with --repeat-each=4, each at the
// reading of the row's line, the first of them having left the chat reading the reply). So it begins by putting the
// two prose sessions back as a fleet just started has them, on its own page, which awaits a list that reads them so
// (`proseAsItBegan` of support/began.ts), and only then opens the list it watches.
test("aRowHeraTakesOverARestingMouseStandsThroughHisNextAnswerAndLeavesWhenTheMouseLeavesTheList", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "a mouse at rest: a finger's tap is the two cases of the tap, below");
  test.setTimeout(420_000);
  await answerMenuInThePane();
  const { page } = await pairIn(fresh, uniqueName("still"));
  await openStream(page);
  await proseAsItBegan(page);
  await atTheListWithoutTheMenu(page);
  try {
    // What the chat of his poll's session reads as the list is opened: the words its row's box is of.
    const chat = page.locator('[data-testid="row"][data-item][data-kind="chat"]').filter({ has: page.getByTestId("row-title").and(page.getByText("dev-prose", { exact: true })) });
    await expect(chat, "the chat of dev-prose, a row of the list as it is opened").toHaveCount(1);
    const stoodAs = await chat.getByTestId("row-line").textContent();
    const menu = await menuComes(page);
    const mine = await pollComes(page, "dev-prose", "Keep the row that hera took where it stands?");
    const next = await pollComes(page, "dev-positron", "Is this the poll that comes up at his answer?");
    await saidTwice(page, [menu, mine, next]);
    const said = (await chat.getByTestId("row-line").textContent()) ?? "";
    const answer = rowButton(rowOf(page, mine), "answer:A");
    await answer.scrollIntoViewIfNeeded();
    const at = await middleOf(answer);
    await page.mouse.move(at.x, at.y);
    const moved = await movedByNoTest(page, at);
    await waitedOut(page, LIST_SETTLE_MS);
    const endPoint = await watchPoint(page, at.x, at.y), endRows = await watchRows(page);
    await answerMenuInThePane();
    const was = wasRow(page, menu);
    await expect(was, "the row of what was, over the mouse").toBeVisible({ timeout: ROW_WAIT_MS + 30_000 });
    await page.waitForTimeout(AFTER_MS);
    const point = await endPoint(), seen = await endRows();
    expect(await moved(), NO_MOUSE_MOVED).toEqual([]);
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
    //
    // hera has one rule for the chat while its session works on his answer, and the case meets one of two outcomes
    // of it. A chat whose turn is the agent's leaves the stream at her next tick, once no write of John's is in
    // flight, and the session's reply brings it back (the contracts' C1.8, rule 10, "By its turn", and "What
    // answers a message of John's"): the rule leaves her no choice. A session of the fleet's replies at once. So
    // where she reads the reply before that tick, the chat's turn is the agent's no longer when the tick comes,
    // and the chat stays a row and reads the reply; and where the tick comes first, the chat leaves for the turn
    // and comes back with the reply, a new row at the list's end. Which of the two a run meets is where his press
    // fell in her rounds (seen 2026-12-18, the case four and five times over in firefox-desktop with every row
    // read ten times a second: the chat's row held where it stood, 4.5 s after his press, and read the reply 5 to
    // 7 s later, in most runs; in the others it was a row of what was 100 ms after it was held, reading `No longer
    // waiting`, and the chat's own row came at the list's end with the reply 5.7 s later. Until then the case read
    // the first alone, and failed at the second where it asked whether the row was held). Each is held here to
    // the rule this file is of: no row that stood moves, and what comes stands at the end.
    await waitedOut(page, LIST_SETTLE_MS);
    const after = await watchRows(page);
    await expect.poll(async () => ((await chat.count()) === 1 ? chat.getByTestId("row-line").textContent() : said),
      { message: "the chat's row reads the session's later word", timeout: ROW_WAIT_MS }).not.toBe(said);
    await page.waitForTimeout(2_000);
    const later = await after();
    expect(await moved(), NO_MOUSE_MOVED).toEqual([]);
    expect(later.moved, "what moved of any row after his answer").toEqual([]);
    const reads = await chat.getByTestId("row-line").textContent(), chatId = (await chat.getAttribute("data-item")) ?? "";
    const wasChat = wasRow(page, chatId), tookTheChat = (await wasChat.count()) > 0;
    measured("his answer to dev-prose's poll: the chat " + (tookTheChat ? "left the stream for the turn, and came back with the reply" : "stayed a row through the turn"));
    if (tookTheChat) {
      // The chat left for the turn: the row that stood stands as a row of what was, over the mouse, reading what
      // it read; and the chat's own row, with the reply, is one row, the list's last.
      await expect(wasChat, "the chat's row of what was, over the mouse").toHaveCount(1);
      await expect(wasChat.getByTestId("row-line"), "the row of what was reads what the chat's row read").toHaveText(said);
      expect(later.stale[chatId], "what the row says became of the chat").toBe("gone: No longer waiting");
      expect((await order(page)).at(-1), "the chat's own row, come with the reply: the list's last").toBe(chatId);
      expect(later.came, "what came after his answer, at the end").toEqual([chatId + " (anew)"]);
    } else {
      // The chat stayed a row: it says that it keeps its box wherever it reads otherwise than it did as the list was
      // opened: by that, and by no chance of two lines of one length, it has not moved.
      expect((await chat.getAttribute("data-held")) === "true", "whether the chat's row says that it keeps its box, reading " + JSON.stringify(reads) + " where it stood as " + JSON.stringify(stoodAs)).toBe(reads !== stoodAs);
    }
    expect(await moved(), NO_MOUSE_MOVED).toEqual([]);
    await expect(was, "the row of what was, the mouse still where it was").toHaveCount(1);
    // The mouse leaves the list: each row of what was goes, the rows under it come up, and no row over the first of them moves.
    const beside = await besideTheList(page, at.y);
    const stoodOrder = await order(page), over = stoodOrder.slice(0, stoodOrder.findIndex((id) => id.startsWith("was ")));
    const endLeft = await watchRows(page);
    await restsNoMore(page);
    await page.mouse.move(beside.x, beside.y);
    await expect(was, "the row of what was, the mouse beside the list").toHaveCount(0, { timeout: 2_000 });
    await expect(wasChat, "the chat's row of what was, where she took the chat, the mouse beside the list").toHaveCount(0, { timeout: 2_000 });
    await page.waitForTimeout(1_000);
    const left = await endLeft();
    if (tookTheChat) {
      // Two rows of what was went, the chat's over dev-menu's, and the watch reads a row of what was under its item,
      // as it reads that item's own row once the other is gone: so the rows over the first are read each by itself.
      expect(left.moved.filter((line) => over.some((id) => line.includes(": the row of " + id + ":") || line.endsWith(": the row of " + id + " is not drawn"))), "what moved of the rows over them").toEqual([]);
    } else {
      expect(movedOver(left, menu), "what moved of the rows over it").toEqual([]);
      expect(left.last, "the rows that stand, in their order").toEqual(left.stood.filter((id) => id !== menu));
    }
    expect(await order(page), "the rows that stand, in their order: every row that stood but those of what was").toEqual(stoodOrder.filter((id) => !id.startsWith("was ")));
    await answered(page, next);
  } catch (fault) {
    throw await namingAnEnginesMove(page, fault);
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
    let moved = await movedByNoTest(page, under);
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
    expect(await moved(), NO_MOUSE_MOVED).toEqual([]);
    // No row has another box, and the rows stand in their order: a Positron row, as the poll a case before this one left, reads its first line
    // alone while its text is away (C1.6), in the box it had.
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
    await restsNoMore(page);
    await page.mouse.move(over.x, over.y);
    moved = await movedByNoTest(page, over);
    await expect(was, "the row of what was, the mouse above it").toHaveCount(0, { timeout: 2_000 });
    await page.waitForTimeout(1_000);
    point = await endPoint();
    seen = await endRows();
    expect(await moved(), NO_MOUSE_MOVED).toEqual([]);
    // The row's own control stands there in every frame, the same element: its words are the row's, with its age, which a minute's turn may change.
    expect([point.stood.startsWith("row " + (rows[place - 1] ?? "") + " | row-open "), point.replaced], "whether the control of the row over it stood where the mouse came to rest, and the frames in which another element stood there").toEqual([true, []]);
    expect(movedOver(seen, first), "what moved of the rows over it").toEqual([]);
    expect(seen.last, "the rows that stand, in their order").toEqual(seen.stood.filter((id) => id !== first));

    // The mouse rests on his poll, and hera takes a row under it, which has a row under it: gone at once.
    await answer.scrollIntoViewIfNeeded();
    const above = await middleOf(answer);
    await restsNoMore(page);
    await page.mouse.move(above.x, above.y);
    moved = await movedByNoTest(page, above);
    const second = await menuComes(page, first);
    const next = await pollComes(page, "dev-positron", "Is this the poll that comes up under the mouse's row?");
    await saidTwice(page, [mine, second, next]);
    // The mouse has rested there since, through what came and through whatever hera took over it meanwhile.
    expect(await moved(), NO_MOUSE_MOVED).toEqual([]);
    endPoint = await watchPoint(page, above.x, above.y);
    endRows = await watchRows(page);
    await answerMenuInThePane();
    await expect(rowOf(page, second), "the row hera took, under the mouse").toHaveCount(0, { timeout: ROW_WAIT_MS + 30_000 });
    await expect(wasRow(page, second), "a row of what was, under the mouse").toHaveCount(0);
    await page.waitForTimeout(2_000);
    point = await endPoint();
    seen = await endRows();
    expect(await moved(), NO_MOUSE_MOVED).toEqual([]);
    expect([point.changed, point.replaced], "what changed under the mouse, and the frames in which another element stood there").toEqual([[], []]);
    // It waits, as every row does for the settle time after a row left the list or a row's text came, and then takes his press where it stood.
    await expect(answer, "his poll's first answer, under the mouse").toBeEnabled({ timeout: 5_000 });
    expect(await middleOf(answer), "where his poll's first answer stands").toEqual(above);
    expect(movedOver(seen, second), "what moved of the rows over it, the mouse's own among them").toEqual([]);
    expect(seen.last, "the rows that stand, in their order").toEqual(seen.stood.filter((id) => id !== second));
    expect(seen.wasFrames[second] ?? 0, "the frames in which the row hera took was drawn as a row of what was").toBe(0);

    // The mouse rests beside the list, and his poll's session moves on: hera takes the poll, which has a row under it. Gone at once.
    const beside = await besideTheList(page, above.y);
    await restsNoMore(page);
    await page.mouse.move(beside.x, beside.y);
    moved = await movedByNoTest(page, beside);
    await page.waitForTimeout(500);
    endPoint = await watchPoint(page, beside.x, beside.y);
    endRows = await watchRows(page);
    later("dev-prose", "Never mind.", { unposted: true });
    scan();
    await expect(rowOf(page, mine), "the row hera took, the mouse beside the list").toHaveCount(0, { timeout: ROW_WAIT_MS + 30_000 });
    await page.waitForTimeout(2_000);
    point = await endPoint();
    seen = await endRows();
    expect(await moved(), NO_MOUSE_MOVED).toEqual([]);
    await expect(page.locator('[data-testid="stream"] [data-testid="row"][data-was]'), "the rows of what was, the mouse beside the list").toHaveCount(0);
    expect([point.changed, point.replaced], "what changed under the mouse, beside the list").toEqual([[], []]);
    expect(Object.values(seen.wasFrames).reduce((sum, frames) => sum + frames, 0), "the frames in which a row of what was was drawn").toBe(0);
    await restsNoMore(page);
    await answered(page, next);
  } catch (fault) {
    throw await namingAnEnginesMove(page, fault);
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
  // The poll he answers is asked by a session with no chat: hera types his answer into its session, and a chat of that
  // session's would leave the list then, after which the page takes no tap for a moment (LIST_SETTLE_MS).
  const first = await pollComes(page, "dev-positron", "Is this the poll he answers by his tap, under the row hera takes?");
  const second = await pollComes(page, "dev-prose", "Is this the poll that stands under his finger then?");
  await saidTwice(page, [menu, first, second]);
  // Both polls on his screen, each with its answers: the first is a Positron item's, whose text the page reads once its row is there.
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
  // No question of dev-positron's stands: its row loses its text as the page is hidden, which brings the change (the case below is of that).
  later("dev-positron", "Never mind.", { unposted: true });
  scan();
  const { page } = await pairIn(fresh, uniqueName("still"));
  await openStream(page);
  const asked = await aPollThatChanges(page);
  try {
    const { id } = asked, menu = rowOf(page, id);
    await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
    await page.waitForTimeout(SECOND_WORD_MS);
    const first = (await menu.getByTestId("row-line").textContent()) ?? "";
    await menu.scrollIntoViewIfNeeded();
    const box = await menu.boundingBox();
    if (box === null) throw new Error("the question's row has no box");
    await page.mouse.move(box.x + ROW_START.x, box.y + ROW_START.y);
    await waitedOut(page, LIST_SETTLE_MS);
    const end = await watchRows(page);
    await asked.changes();
    const was = page.locator('[data-testid="row"][data-was="' + id + '"]');
    await expect(was, "the row of what was").toBeVisible({ timeout: ROW_WAIT_MS });
    await page.waitForTimeout(AFTER_MS);
    const seen = await end();
    still(seen, "a question that changed");
    expect([seen.came, seen.stale], "the item's row came, and the row that stood says what became of its item").toEqual([[id + " (anew)"], { [id]: "changed: Changed: see the end" }]);
    await expect(was.getByTestId("row-line"), "the row of what was reads what it read").toHaveText(first);
    const anew = rowOf(page, id);
    await expect(anew.getByTestId("row-line"), "the item's row reads the new question").not.toHaveText(first);
    expect(await sectionOf(anew), "the part of the list the item's row stands in").toBe("new");
  } finally {
    await asked.end();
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
    const moved = await movedByNoTest(page, { x, y });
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
    // A question comes, and changes.
    const changing = await aPollThatChanges(page);
    await expect(rowOf(page, changing.id)).toBeVisible({ timeout: ROW_WAIT_MS });
    await page.waitForTimeout(SECOND_WORD_MS);
    await changing.changes();
    await page.waitForTimeout(SECOND_WORD_MS);
    const seen = await end();
    expect(seen.frames, "the frames read").toBeGreaterThan(100);
    expect(seen.stood, "what stood under the pointer").toContain("row " + asked + " | row-action answer:A | ");
    // The test never moved the mouse: an engine that says it went to nothing of the page moved it, and the list then lets go of the rows of what was over it (`movedByNoTest`, above).
    expect(await moved(), NO_MOUSE_MOVED).toEqual([]);
    expect([seen.changed, seen.replaced, seen.takes], "what changed under the pointer, the frames in which another element stood there, and whether it takes his press").toEqual([[], [], true]);
    // His own press there answers the row that stood there, and no other.
    await page.mouse.click(x, y);
    await expect(poll).toHaveCount(0, { timeout: WRITE_WAIT_MS });
  } catch (fault) {
    throw await namingAnEnginesMove(page, fault);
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
  // Park the session's existing chat before the poll comes, so only the poll is taken during the watch.
  const chat = chatRow(page, "dev-prose");
  if (await chat.count() > 0) {
    await openChat(page, "dev-prose");
    const parked = page.waitForResponse((response) => response.url().includes("/v1/chats/") && response.url().endsWith("/done") && response.request().method() === "POST" && response.status() === 202, { timeout: WRITE_WAIT_MS });
    await page.getByTestId("done-for-now").click();
    await parked;
    await atTheList(page);
    await expect(chat).toHaveCount(0, { timeout: WRITE_WAIT_MS });
  }
  const asked = "ask:" + declare("dev-prose", ["--ask", "Does the row of what was at the list's end leave by itself?", ...KEEP_OR_NOT]);
  scan();
  const poll = rowOf(page, asked);
  await expect(poll).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(chat, "the session has no preceding chat row").toHaveCount(0);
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
  // Only the poll's row is gone: the rows that stand are the first of those that stood, in their order, and none of them has another box in any frame.
  expect(rows.moved.filter((line) => !line.endsWith(" is not drawn")), "what moved of the rows that stand").toEqual([]);
  expect(rows.last.length, "the rows that stand").toBeLessThan(rows.stood.length);
  expect(rows.stood.slice(rows.last.length), "only the test poll left").toEqual([asked]);
  expect(rows.last, "the rows that stand, the first of those that stood").toEqual(rows.stood.slice(0, rows.last.length));
  expect(await page.locator('[data-testid="stream"] [data-testid="row"]').last().getAttribute("data-item"), "the list's last row is an item's own").not.toBeNull();
});

// A trailing row can be made stale and removed before the DOM ever draws data-was. Near the foot, its departure must not clamp the scroller.
test("aTailTakenAtTheFootDoesNotMoveTheRestingControl", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a finger does not rest on a control between touches");
  test.setTimeout(240_000);
  // dev-menu's question is the older of the fleet's two, so that its row is the one over the tail and dev-permission's stands above it.
  openForm("dev-menu");
  await answerDialogInThePane();
  openForm("dev-permission");
  const { page } = await pairIn(fresh, uniqueName("still-foot"));
  // Leave room above the trailing poll for the preceding control, including in the full file's longer fleet.
  await page.setViewportSize({ width: 390, height: 500 });
  await openStream(page);
  for (const title of ["dev-menu", "dev-permission"]) await expect(question(page, title)).toBeVisible({ timeout: ROW_WAIT_MS });
  await openListAnew(page);
  await atTheList(page);
  const chat = chatRow(page, "dev-prose");
  if (await chat.count() > 0) {
    await openChat(page, "dev-prose");
    const parked = page.waitForResponse((response) => response.url().includes("/v1/chats/") && response.url().endsWith("/done") && response.request().method() === "POST" && response.status() === 202, { timeout: WRITE_WAIT_MS });
    await page.getByTestId("done-for-now").click();
    await parked;
    await atTheList(page);
    await expect(chat).toHaveCount(0, { timeout: WRITE_WAIT_MS });
  }
  const asked = "ask:" + declare("dev-prose", ["--ask", "Does the tail leave the scroller in place?", ...KEEP_OR_NOT]);
  scan();
  const poll = rowOf(page, asked);
  await expect(poll).toBeVisible({ timeout: ROW_WAIT_MS });
  await page.waitForTimeout(SECOND_WORD_MS);
  await waitedOut(page, LIST_SETTLE_MS);
  await expect(page.locator('[data-testid="stream"] [data-testid="row"]').last()).toHaveAttribute("data-item", asked);
  const menu = question(page, "dev-menu");
  await menu.scrollIntoViewIfNeeded();
  const scroller = page.locator('[data-testid="stream"]').locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " scroll ")][1]');
  await scroller.evaluate((one) => { one.scrollTop = one.scrollHeight - one.clientHeight; });
  // The coordinator's hardening of 2026-12-18. The point must be dev-menu's first answer as the page says of it, and not only by the button's
  // box: in a list made longer by what the fleet lists, the button at the foot's scroll stood under what covers the scroller's top, and the
  // case failed three ways in a week with its point on a section's sticky head (`QUESTIONS 4`), on the freshness line, and on the page's
  // header (`Inbox 5`). Where the point is not the button's, the scroller is brought back by as little as stands the button clear, under
  // whatever is stuck at the scroller's top and over its foot, and the point is asked again; the assertions under it hold the scroller to
  // where the tail's going would still clamp it.
  const answer = rowButton(menu, "answer:1");
  const onTheAnswer = (): Promise<boolean> => answer.evaluate((button) => {
    const box = button.getBoundingClientRect(), hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return hit !== null && button.contains(hit);
  });
  for (let tries = 0; tries < 3 && !(await onTheAnswer()); tries += 1) {
    await answer.evaluate((button) => {
      const scroll = button.closest(".scroll");
      if (scroll === null) return;
      const view = scroll.getBoundingClientRect(), box = button.getBoundingClientRect();
      // What is stuck at the scroller's top: the lowest foot of a section's head that stands there.
      const stuck = [...scroll.querySelectorAll(".stream-list > li.run-head")].map((head) => head.getBoundingClientRect()).filter((head) => head.top <= view.top + 1)
        .reduce((foot, head) => Math.max(foot, head.bottom), view.top);
      const clear = 8;
      if (box.top < stuck + clear) scroll.scrollTop -= Math.ceil(stuck + clear - box.top);
      else if (box.bottom > view.bottom - clear) scroll.scrollTop += Math.ceil(box.bottom - (view.bottom - clear));
    });
  }
  expect(await onTheAnswer(), "dev-menu's first answer is what the page has at its own middle, under nothing that covers the scroller").toBe(true);
  const before = await scroller.evaluate((one) => one.scrollTop);
  const pollHeight = await poll.evaluate((one) => one.getBoundingClientRect().height);
  const beforeRange = await scroller.evaluate((one) => one.scrollHeight - one.clientHeight);
  expect(before, "the scroller is at its foot").toBeGreaterThan(0);
  expect(beforeRange - pollHeight, "the tail's removal would clamp an unheld scroller").toBeLessThan(before);
  const box = await answer.boundingBox();
  if (box === null) throw new Error("dev-menu's first answer has no box");
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  expect(y).toBeGreaterThan(0);
  expect(y).toBeLessThan(500);
  expect(await answer.evaluate((button, point) => {
    const hit = document.elementFromPoint(point.x, point.y);
    return hit !== null && button.contains(hit);
  }, { x, y }), "the point the mouse is moved to is dev-menu's first answer").toBe(true);
  await page.mouse.move(x, y);
  await waitedOut(page, LIST_SETTLE_MS);
  const endPoint = await watchPoint(page, x, y), endRows = await watchRows(page);
  later("dev-prose", "Never mind.", { unposted: true });
  scan();
  await expect(poll).toHaveCount(0, { timeout: ROW_WAIT_MS + 30_000 });
  await page.waitForTimeout(AFTER_MS);
  const point = await endPoint(), rows = await endRows();
  const menuId = await menu.getAttribute("data-item");
  expect(point.stood, "the watch began on dev-menu's first answer").toBe("row " + menuId + " | row-action answer:1 | " + STRICT);
  expect(rows.stood.at(-1), "the watched tail was the poll").toBe(asked);
  expect(rows.wasFrames[asked] ?? 0, "the tail was never painted as a row of what was").toBe(0);
  expect([point.changed, point.replaced, point.takes], "the control under the pointer").toEqual([[], [], true]);
  const unheldRange = await scroller.evaluate((one) => {
    const room = one.querySelector(".stream-held");
    return one.scrollHeight - (room?.getBoundingClientRect().height ?? 0) - one.clientHeight;
  });
  expect(unheldRange, "without the held room the scroller could not remain here").toBeLessThan(before);
  expect(rows.last, "only a suffix has left").toEqual(rows.stood.slice(0, rows.last.length));
  expect(rows.last.length).toBeLessThan(rows.stood.length);
  for (const id of rows.last)
    expect(rows.moved.filter((line) => line.includes(": the row of " + id + ":")), "the surviving row " + id).toEqual([]);
  expect(await scroller.evaluate((one) => one.scrollTop), "the scroller did not clamp").toBe(before);
});

test("aTakenOnlyRowLeavesNoBlankHeldRoom", async ({ fresh, guard, browserName }) => {
  test.setTimeout(240_000);
  // The fleet's one risky poll is answered, so that the filter below shows the test's own alone.
  await answerDialogInThePane();
  const { page } = await pairIn(fresh, uniqueName("still-empty"));
  await page.setViewportSize({ width: 390, height: 300 });
  await atTheList(page);
  const asked = "ask:" + declare("dev-prose", ["--ask", "Does the empty list stay visible? ".repeat(8), "--risky", ...KEEP_OR_NOT]);
  scan();
  const poll = rowOf(page, asked);
  await expect(poll).toBeVisible({ timeout: ROW_WAIT_MS });
  await page.getByTestId("filter-open").click();
  await page.locator('[data-testid="filter-kind"][data-kind="poll"]').check();
  await page.getByTestId("filter-risky").check();
  await page.getByTestId("filter-done").click();
  const rows = page.locator('[data-testid="stream"] [data-testid="row"]');
  await expect(rows).toHaveCount(1, { timeout: ROW_WAIT_MS });
  await expect(poll).toBeVisible();
  await page.waitForTimeout(SECOND_WORD_MS);
  await waitedOut(page, LIST_SETTLE_MS);
  const scroller = page.locator('[data-testid="stream"]').locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " scroll ")][1]');
  await scroller.evaluate((one) => { one.scrollTop = one.scrollHeight; });
  await expect.poll(() => scroller.evaluate((one) => one.scrollTop)).toBeGreaterThan(0);
  later("dev-prose", "Never mind.", { unposted: true });
  scan();
  await expect(poll).toHaveCount(0, { timeout: ROW_WAIT_MS + 30_000 });
  await expect(rows).toHaveCount(0);
  await expect.poll(() => page.locator('[data-testid="stream"] > .stream-held').evaluate((one) => one.getBoundingClientRect().height)).toBe(0);
  await expect(page.getByTestId("filter-bar")).toBeInViewport();
  await takeSelectReports(guard, browserName, 1);
});

test("aVisibleFilterControlStaysUnderTheRestingPointerWhenTheOnlyRowLeaves", async ({ fresh, guard, browserName }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a mouse");
  test.setTimeout(240_000);
  // The fleet's one risky poll is answered, so that the filter below shows the test's own alone.
  await answerDialogInThePane();
  const { page } = await pairIn(fresh, uniqueName("still-empty-tool"));
  await page.setViewportSize({ width: 1280, height: 230 });
  await atTheList(page);
  const asked = "ask:" + declare("dev-prose", ["--ask", "Does the filter stay still? ".repeat(8), "--risky", ...KEEP_OR_NOT]);
  scan();
  const poll = rowOf(page, asked);
  await expect(poll).toBeVisible({ timeout: ROW_WAIT_MS });
  await page.getByTestId("filter-open").click();
  await page.locator('[data-testid="filter-kind"][data-kind="poll"]').check();
  await page.getByTestId("filter-risky").check();
  await page.getByTestId("filter-done").click();
  const rows = page.locator('[data-testid="stream"] [data-testid="row"]');
  await expect(rows).toHaveCount(1, { timeout: ROW_WAIT_MS });
  await page.waitForTimeout(SECOND_WORD_MS);
  await waitedOut(page, LIST_SETTLE_MS);
  const scroller = page.locator('[data-testid="stream"]').locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " scroll ")][1]');
  await scroller.evaluate((one) => { one.scrollTop = 30; });
  await expect.poll(() => scroller.evaluate((one) => one.scrollTop)).toBe(30);
  const clear = page.getByTestId("filter-clear");
  await expect(clear).toBeInViewport();
  const bounds = await clear.boundingBox();
  if (bounds === null) throw new Error("filter clear has no box");
  const x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2;
  await page.mouse.move(x, y);
  await waitedOut(page, LIST_SETTLE_MS);
  const point = await watchPoint(page, x, y);
  later("dev-prose", "Never mind.", { unposted: true });
  scan();
  await expect(poll).toHaveCount(0, { timeout: ROW_WAIT_MS + 30_000 });
  await expect(rows).toHaveCount(0);
  const observed = await point();
  expect(observed.stood, "the watch began on filter Clear").toContain("filter-clear");
  expect([observed.changed, observed.replaced], "filter control under the pointer").toEqual([[], []]);
  const extent = await scroller.evaluate((one) => ({ top: one.scrollTop, range: one.scrollHeight - one.clientHeight
    - (one.querySelector(".stream-held")?.getBoundingClientRect().height ?? 0) }));
  expect(extent.top).toBe(30);
  expect(extent.range, "the unheld scroller would have clamped").toBeLessThan(extent.top);
  await takeSelectReports(guard, browserName, 1);
});

test("anOpenFilterMenuStaysUnderTheRestingPointerWhenTheLastRowsLeave", async ({ fresh, guard, browserName }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: an overhanging filter menu");
  test.setTimeout(240_000);
  // The fleet's one risky poll is answered, so that the filter below shows the test's own alone.
  await answerDialogInThePane();
  const { page } = await pairIn(fresh, uniqueName("still-empty-menu"));
  await page.setViewportSize({ width: 1280, height: 270 });
  await atTheList(page);
  const asked = "ask:" + declare("dev-prose", ["--ask", "Does the open filter stay still? ".repeat(8), "--risky", ...KEEP_OR_NOT]);
  const another = "ask:" + declare("dev-positron", ["--ask", "Does the filter remain steady? ".repeat(8), "--risky", ...KEEP_OR_NOT]);
  scan();
  const poll = rowOf(page, asked);
  await expect(poll).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(rowOf(page, another)).toBeVisible({ timeout: ROW_WAIT_MS });
  await page.getByTestId("filter-open").click();
  await page.locator('[data-testid="filter-kind"][data-kind="poll"]').check();
  await page.getByTestId("filter-risky").check();
  await page.getByTestId("filter-done").click();
  const rows = page.locator('[data-testid="stream"] [data-testid="row"]');
  await expect(rows).toHaveCount(2, { timeout: ROW_WAIT_MS });
  await page.waitForTimeout(SECOND_WORD_MS);
  await waitedOut(page, LIST_SETTLE_MS);
  await page.getByTestId("filter-open").click();
  await expect.poll(() => page.evaluate(() => document.activeElement?.closest(".stream-tools > .menu") != null)).toBe(true);
  const scroller = page.locator('[data-testid="stream"]').locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " scroll ")][1]');
  await scroller.evaluate((one) => { one.scrollTop = 160; });
  const geometry = await scroller.evaluate((one) => {
    const list = one.querySelector(".stream-list"), menu = one.querySelector(".stream-tools > .menu");
    return { top: one.getBoundingClientRect().top, listTop: list?.getBoundingClientRect().top,
             menuBottom: menu?.getBoundingClientRect().bottom, scroll: one.scrollTop };
  });
  expect(geometry.scroll).toBeGreaterThan(0);
  expect(geometry.listTop).toBeLessThanOrEqual(geometry.top);
  expect(geometry.menuBottom).toBeGreaterThan(geometry.top);
  const done = page.getByTestId("filter-done");
  await expect(done).toBeInViewport();
  const bounds = await done.boundingBox();
  if (bounds === null) throw new Error("filter Done has no box");
  const x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2;
  await page.mouse.move(x, y);
  await waitedOut(page, LIST_SETTLE_MS);
  const point = await watchPoint(page, x, y);
  later("dev-prose", "Never mind.", { unposted: true });
  later("dev-positron", "Never mind.", { unposted: true });
  scan();
  await expect(poll).toHaveCount(0, { timeout: ROW_WAIT_MS + 30_000 });
  await expect(rowOf(page, another)).toHaveCount(0, { timeout: ROW_WAIT_MS + 30_000 });
  const observed = await point();
  expect(observed.stood, "the watch began on filter Done").toContain("filter-done");
  expect([observed.changed, observed.replaced], "open filter under the pointer").toEqual([[], []]);
  const extent = await scroller.evaluate((one) => ({ top: one.scrollTop, held: one.querySelector(".stream-held")?.getBoundingClientRect().height ?? 0 }));
  expect(extent.top).toBe(geometry.scroll);
  expect(extent.held, "the room is held while the open panel overhangs").toBeGreaterThan(0);
  await takeSelectReports(guard, browserName, 2);
});

// Where a page keeps what its list drew, frame by frame, in the case below; in the cases after it, what stood at the mouse's point; and whether an
// answer could be pressed.
const LIST_STATES = "__stillListStates";
const POINT_STATES = "__stillPointStates";
const HELD_ANSWER = "__stillHeldAnswer";

// audit-54b, N2, fixed 2026-12-18 (CC-217): one taking of hera's both takes the rows that are shown and brings one
// new row. The new row goes after everything (stable.ts), so the rows taken are no tail: they stand as rows of what
// was, and the screen then lets them go. The list kept its extent as they left (src/ui/look/extent.ts), whatever was
// left to see, and the one row that came stood at the list's top, above a screen of blank room, until he scrolled.
// The room is held so that nothing in view moves; where nothing of the list is in view over it, it keeps nothing,
// and is let go in that drawing.
//
// On a device of the test's own, five risky polls are joined to its syncs, which hera holds none of (the wire sample
// `c17-poll`, each under an id of its own), and the list is filtered to them and scrolled to its foot, in a window
// short enough that what one row leaves ends above what the scroller then shows. The mouse rests off the list, on
// the page's heading, so that every row of what was is let go. Then one sync brings all five as answered at their
// terminals, and a sixth poll with them: one page of events, which the page takes as one taking.
//
// Every frame is read meanwhile: the list is the five, and then the sixth alone, with no frame of an empty list
// between them, which says that the sixth came in the taking that took the five (in a frame between the two, where
// one is painted, the five stand as rows of what was over the sixth; with no pointer on the list they are let go
// before it is). Then the sixth is in view, the room at the list's foot has no height, and the scroller stands
// where the rows that are left reach. (With the release taken out again the sixth row stood above the window, over
// a room taller than the scroller's whole view.)
test("aTakingThatTakesTheShownRowsAndBringsOneRowLeavesNoScreenOfBlankRoom", async ({ fresh, guard, browserName }) => {
  test.setTimeout(240_000);
  await answerDialogInThePane();
  const { page } = await pairIn(fresh, uniqueName("still-taken"));
  await page.setViewportSize({ width: 390, height: 420 });
  const read: unknown = JSON.parse(fixture("c17-poll"));
  const sample = objectOf(read);
  // The poll numbered `n`, risky, asked a second after the one before it; with `over`, as hera says it later.
  const poll = async (n: number, over: Record<string, unknown> = {}): Promise<Record<string, unknown>> => {
    const router = n.toString(16).padStart(12, "e");
    const item = { ...sample, id: "qna:" + router, tag: n.toString(16).padStart(16, "e"), since: new Date(Date.now() + n * 1_000).toISOString(),
      native: { ...objectOf(sample["native"]), router_id: router }, risk: { level: "risky", rule: null, context_word: null }, ...over };
    return { ...item, display_digest: await digestOf({ item }) };
  };
  const shown = await Promise.all([1, 2, 3, 4, 5].map((n) => poll(n)));
  const ids = shown.map((item) => String(item["id"]));
  // A routine poll, which the filter hides, said first in each sync and never changed: a sync's first joined event can be one the page's cursor
  // has passed, where an event of the fleet's own came on the stream meanwhile (src/core/net/sync.ts, `#keep`), and is then not taken; it is
  // this one, and nothing of the case is lost with it (audit-60's observation on its own probe).
  const first = await poll(0, { risk: { level: "routine", rule: null, context_word: null } });
  let end = await join(page, [first, ...shown]);
  try {
    await openStream(page);
    await expect(rowOf(page, ids[4] ?? "")).toBeVisible({ timeout: ROW_WAIT_MS });
    await page.getByTestId("filter-open").click();
    await page.locator('[data-testid="filter-kind"][data-kind="poll"]').check();
    await page.getByTestId("filter-risky").check();
    await page.getByTestId("filter-done").click();
    const rows = page.locator('[data-testid="stream"] [data-testid="row"]');
    await expect(rows, "the list, filtered to the test's five polls").toHaveCount(5, { timeout: ROW_WAIT_MS });
    await waitedOut(page, LIST_SETTLE_MS);
    const scroller = page.locator('[data-testid="stream"]').locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " scroll ")][1]');
    await scroller.evaluate((one) => { one.scrollTop = one.scrollHeight; });
    await expect.poll(() => scroller.evaluate((one) => one.scrollTop)).toBeGreaterThan(0);
    // Where the scroller stands, and where what one row leaves of the list would end: the list's own top in what scrolls, a section's head and a row.
    const before = await scroller.evaluate((one) => {
      const list = one.querySelector(".stream-list"), head = one.querySelector(".stream-list > li.run-head"), row = one.querySelector('.stream-list > li[data-testid="row"]');
      const top = one.getBoundingClientRect().top;
      return { scrolled: one.scrollTop, range: one.scrollHeight - one.clientHeight, shown: one.clientHeight,
               left: (list?.getBoundingClientRect().top ?? 0) - top + one.scrollTop + (head?.getBoundingClientRect().height ?? 0) + (row?.getBoundingClientRect().height ?? 0) };
    });
    expect(before.scrolled, "the scroller is at its foot").toBeGreaterThanOrEqual(before.range - 1);
    expect(before.left, "what one row leaves of the list ends above what the scroller shows").toBeLessThan(before.scrolled);
    // The mouse rests off the list, on the page's heading: no pointer rests on a row, and every row of what was is let go.
    const heading = await page.getByTestId("stream-title").boundingBox();
    if (heading === null) throw new Error("the page's heading has no box");
    const at = { x: heading.x + heading.width / 2, y: heading.y + heading.height / 2 };
    await page.mouse.move(at.x, at.y);
    expect(await page.getByTestId("stream").evaluate((root, point) => {
      const hit = document.elementFromPoint(point.x, point.y);
      return hit === null || root.contains(hit) || root.matches(":hover");
    }, at), "whether the mouse rests on the list").toBe(false);
    // From here on, what the list draws in each frame, said once for as long as it stands: each row by its item, a row of what was as `was` and its item.
    await page.evaluate((name) => {
      const states: string[] = [];
      Reflect.set(window, name, states);
      const read = (): void => {
        if (Reflect.get(window, name) !== states) return;
        const now = [...document.querySelectorAll('[data-testid="stream"] [data-testid="row"]')].map((row) => row.getAttribute("data-item") ?? "was " + (row.getAttribute("data-was") ?? "")).join(", ");
        if (states.at(-1) !== now) states.push(now);
        requestAnimationFrame(read);
      };
      requestAnimationFrame(read);
    }, LIST_STATES);
    // One sync: the five answered at their terminals, and the sixth asked.
    const gone = { state: "resolved_elsewhere", stream: null, rev: 2, reason: { code: "answered_in_pane", text: "Answered in the pane", at: new Date().toISOString() } };
    const came = await poll(6);
    const cameId = String(came["id"]);
    const taken = await Promise.all([1, 2, 3, 4, 5].map((n) => poll(n, { ...gone, since: shown[n - 1]?.["since"] })));
    await end();
    end = await join(page, [first, ...taken, came]);
    await setVisibility(page, "hidden");
    await setVisibility(page, "visible");
    await expect(rowOf(page, cameId), "the row that came").toHaveCount(1, { timeout: ROW_WAIT_MS });
    for (const id of ids) await expect(rowOf(page, id), "the row of " + id + ", which hera took").toHaveCount(0, { timeout: ROW_WAIT_MS });
    await expect(page.locator('[data-testid="stream"] [data-testid="row"][data-was]'), "the rows of what was, let go").toHaveCount(0, { timeout: ROW_WAIT_MS });
    await page.waitForTimeout(1_000);
    const states = await page.evaluate((name) => {
      const kept: unknown = Reflect.get(window, name);
      Reflect.set(window, name, null);
      return Array.isArray(kept) ? kept.map(String) : [];
    }, LIST_STATES);
    // The five as the list had them, newest first; the same as rows of what was over the sixth; and the sixth alone.
    const five = [...ids].reverse();
    const stood = five.join(", "), between = [...five.map((id) => "was " + id), cameId].join(", ");
    expect([states[0], states.at(-1)], "the list as the taking found it, and as it left it").toEqual([stood, cameId]);
    expect(states.slice(1, -1).filter((state) => state !== between), "what the list drew between the two, but the five as rows of what was over the row that came").toEqual([]);
    // The row is in view, the room has no height, and the scroller stands within what the list holds.
    await expect(rowOf(page, cameId), "the row that came, on his screen").toBeInViewport();
    const after = await scroller.evaluate((one) => ({ scrolled: one.scrollTop, range: one.scrollHeight - one.clientHeight,
      held: one.querySelector(".stream-held")?.getBoundingClientRect().height ?? -1 }));
    expect(after.held, "the room held at the list's foot").toBe(0);
    expect(after.scrolled, "the scroller came back to what the list holds").toBeLessThan(before.scrolled);
    expect(after.scrolled, "and stands within it").toBeLessThanOrEqual(after.range);
    await takeSelectReports(guard, browserName, 1);
  } finally {
    await end();
  }
});

// The stage of the four cases below, each of a mouse at rest on the list while hera takes rows from under it. On a
// device of the test's own, in a window of 390 by 420, eight risky polls are joined to its syncs (the wire sample
// `c17-poll`; hera holds none of them), the list is filtered to them, and scrolled so that the rows over the last
// ones, the run, end 3 px above the scroller's top. The mouse comes to rest on a row of the run, at a point the page
// says is that row's. From then on every frame is read: what stands at the mouse's point, where the scroller
// stands, and how tall the room at the list's foot is, each said once for as long as it is so. A frame in which the
// page is under the cover of a page that is put away is not read, as in a watch of a point (support/still.ts): a
// taking puts the page away for a moment to have it sync, and nothing is shown him then. A frame in which a sheet
// stands open over the page says `sheet` for what stands at the point, with the scroller and the room as they are.
interface PointState { t: number; under: string; scrolled: number; held: number }
interface RunStage {
  page: Page; scroller: Locator; rows: Locator;
  // The mouse's point, what the page said stood there as it came to rest, and the scroller then.
  at: { x: number; y: number }; under: string; before: { scrolled: number; shown: number };
  // The rows in their order, by their items: those of the run, and those over it.
  taken: string[]; kept: string[];
  // The answers the page has sent, by their items.
  sent: string[];
  // One sync says the rows of `which` answered at their terminals, the run where none is named, and every other row as it is; awaited until they are gone as items' rows.
  takes(which?: readonly string[]): Promise<void>;
  // The frames read so far.
  states(): Promise<PointState[]>;
  // The mouse leaves the list for the page's heading, by a move of his.
  leaves(): Promise<void>;
  ends(): Promise<void>;
}

// The rest time of a row that another hand moved (REST_MS of src/core/stream/stillness.ts).
const HELD_REST_MS = 600;

async function aRunUnderAMouseAtRest(fresh: Parameters<typeof pairIn>[0], name: string): Promise<RunStage> {
  await answerDialogInThePane();
  const { page } = await pairIn(fresh, uniqueName(name));
  await page.setViewportSize({ width: 390, height: 420 });
  const read: unknown = JSON.parse(fixture("c17-poll"));
  const sample = objectOf(read);
  const poll = async (n: number, over: Record<string, unknown> = {}): Promise<Record<string, unknown>> => {
    const router = n.toString(16).padStart(12, "d");
    const item = { ...sample, id: "qna:" + router, tag: n.toString(16).padStart(16, "d"), since: new Date(Date.now() + n * 1_000).toISOString(),
      native: { ...objectOf(sample["native"]), router_id: router }, risk: { level: "risky", rule: null, context_word: null }, ...over };
    return { ...item, display_digest: await digestOf({ item }) };
  };
  const shown = await Promise.all([1, 2, 3, 4, 5, 6, 7, 8].map((n) => poll(n)));
  const ids = shown.map((item) => String(item["id"]));
  // Said first in each sync and never changed, and hidden by the filter (the case above says why).
  const first = await poll(0, { risk: { level: "routine", rule: null, context_word: null } });
  const sent: string[] = [];
  page.on("request", (request) => {
    const found = /\/v1\/items\/([^/]+)\/answer$/.exec(new URL(request.url()).pathname);
    if (request.method() === "POST" && found !== null) sent.push(decodeURIComponent(found[1] ?? ""));
  });
  let end = await join(page, [first, ...shown]);
  try {
    await openStream(page);
    await expect(rowOf(page, ids[7] ?? "")).toBeVisible({ timeout: ROW_WAIT_MS });
    await page.getByTestId("filter-open").click();
    await page.locator('[data-testid="filter-kind"][data-kind="poll"]').check();
    await page.getByTestId("filter-risky").check();
    await page.getByTestId("filter-done").click();
    const rows = page.locator('[data-testid="stream"] [data-testid="row"]');
    await expect(rows, "the list, filtered to the test's eight polls").toHaveCount(8, { timeout: ROW_WAIT_MS });
    await waitedOut(page, LIST_SETTLE_MS);
    const scroller = page.locator('[data-testid="stream"]').locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " scroll ")][1]');
    // The rows in their order, each by its item, with its top and its height in what scrolls; and how far the scroller goes.
    const layout = await scroller.evaluate((one) => {
      const top = one.getBoundingClientRect().top;
      return { range: one.scrollHeight - one.clientHeight, shown: one.clientHeight,
        rows: [...one.querySelectorAll('.stream-list > li[data-testid="row"]')].map((row) => ({ id: row.getAttribute("data-item") ?? "", top: row.getBoundingClientRect().top - top + one.scrollTop,
          height: row.getBoundingClientRect().height })) };
    });
    // The last row whose top the scroller can put 3 px above its own: from it to the list's end is the run, and the rows over it end out of view.
    let from = -1;
    layout.rows.forEach((row, place) => {
      if (Math.ceil(row.top) + 3 <= layout.range) from = place;
    });
    expect(from, "a row that can stand at the scroller's top, with rows over it").toBeGreaterThan(1);
    const top = layout.rows[from];
    if (top === undefined) throw new Error("no row at the scroller's top");
    // A whole number of pixels, which every engine keeps as it is given.
    const to = Math.ceil(top.top) + 3;
    await scroller.evaluate((one, place) => { one.scrollTop = place; }, to);
    await expect.poll(() => scroller.evaluate((one) => one.scrollTop), "the scroller, the run's first row at its top").toBe(to);
    const taken = layout.rows.slice(from).map((row) => row.id), kept = layout.rows.slice(0, from).map((row) => row.id);
    // The mouse comes to rest in the scroller's middle, or a little way into the run's second row where that is higher: on a row of the run.
    const box = await scroller.boundingBox();
    if (box === null) throw new Error("the scroller has no box");
    const at = { x: box.x + box.width / 2, y: box.y + Math.min(box.height / 2, top.height + 20) };
    await page.mouse.move(at.x, at.y - 30);
    await page.mouse.move(at.x, at.y, { steps: 3 });
    await waitedOut(page, LIST_SETTLE_MS);
    const under = await page.evaluate((point) => {
      const row = document.elementFromPoint(point.x, point.y)?.closest("li[data-item]") ?? null;
      return row === null ? "no row" : "row " + (row.getAttribute("data-item") ?? "");
    }, at);
    expect(taken.map((id) => "row " + id), "the mouse rests on a row of the run, as the page says of its point").toContain(under);
    const before = await scroller.evaluate((one) => ({ scrolled: one.scrollTop, shown: one.clientHeight }));
    await page.evaluate(({ name: kept, point }) => {
      const states: { t: number; under: string; scrolled: number; held: number }[] = [];
      Reflect.set(window, kept, states);
      const read = (): void => {
        if (Reflect.get(window, kept) !== states) return;
        const hit = document.elementFromPoint(point.x, point.y);
        if (hit?.closest('[data-testid="cover"]') != null) {
          requestAnimationFrame(read);
          return;
        }
        const row = hit?.closest("li[data-item]") ?? null, was = hit?.closest("li[data-was]") ?? null;
        const now = { t: Math.round(performance.now()),
          under: document.querySelector("dialog[open]") !== null ? "sheet" : row !== null ? "row " + (row.getAttribute("data-item") ?? "") : was !== null ? "was " + (was.getAttribute("data-was") ?? "")
            : hit?.closest(".stream-held") != null ? "room" : hit === null ? "nothing" : hit.tagName.toLowerCase() + "." + hit.className,
          scrolled: Math.round(document.querySelector('[data-testid="stream"]')?.closest(".scroll")?.scrollTop ?? -1),
          held: Math.round(document.querySelector('[data-testid="stream"] > .stream-held')?.getBoundingClientRect().height ?? -1) };
        const last = states.at(-1);
        if (last === undefined || last.under !== now.under || last.scrolled !== now.scrolled || last.held !== now.held) states.push(now);
        requestAnimationFrame(read);
      };
      requestAnimationFrame(read);
    }, { name: POINT_STATES, point: at });
    return {
      page, scroller, rows, at, under, before, taken, kept, sent,
      takes: async (which = taken) => {
        const gone = { state: "resolved_elsewhere", stream: null, rev: 2, reason: { code: "answered_in_pane", text: "Answered in the pane", at: new Date().toISOString() } };
        const answered = await Promise.all(which.map((id) => {
          const n = ids.indexOf(id) + 1;
          return poll(n, { ...gone, since: shown[n - 1]?.["since"] });
        }));
        await end();
        // The rows that stay are said again first, as they are.
        end = await join(page, [first, ...shown.filter((item) => !which.includes(String(item["id"]))), ...answered]);
        await setVisibility(page, "hidden");
        await setVisibility(page, "visible");
        for (const id of which) await expect(rowOf(page, id), "the row of " + id + ", which hera took").toHaveCount(0, { timeout: ROW_WAIT_MS });
      },
      states: () => page.evaluate((kept) => {
        const read: unknown = Reflect.get(window, kept);
        return Array.isArray(read) ? (read as PointState[]).map((one) => ({ ...one })) : [];
      }, POINT_STATES),
      leaves: async () => {
        const heading = await page.getByTestId("stream-title").boundingBox();
        if (heading === null) throw new Error("the page's heading has no box");
        const away = { x: heading.x + heading.width / 2, y: heading.y + heading.height / 2 };
        await page.mouse.move(away.x, away.y, { steps: 4 });
        expect(await page.getByTestId("stream").evaluate((root, point) => {
          const hit = document.elementFromPoint(point.x, point.y);
          return hit === null || root.contains(hit) || root.matches(":hover");
        }, away), "whether the mouse still rests on the list").toBe(false);
      },
      ends: async () => {
        await page.evaluate((kept) => { Reflect.set(window, kept, null); }, POINT_STATES).catch(() => undefined);
        await end();
      },
    };
  } catch (fault) {
    await end();
    throw fault;
  }
}

// audit-60's F1, fixed 2026-12-18 (CC-217), by the auditor's own probe: the release of the case above, let go
// whatever the pointer, moved a live row under a mouse at rest. hera takes the rows at the list's end, every row that
// shows, while the mouse rests on one of them. Those rows are a trailing run of rows of what was, which the taking
// itself leaves out, whatever the pointer (stable.ts, `trailed`); the list keeps its extent, so that the rows over
// the run stay (extent.ts); and where those rows end above what the scroller shows, the room is all that shows. Let
// go then, in the frame of the taking, the scroller came back (932 to 694 in the auditor's reading, in three
// engines) and the row over the run stood under the mouse, live: a click with no move answered it once its rest
// time was over. John's rule: "If there is a button under my cursor, there should never, ever, be any way in which
// the content under that cursor can change without me explicitly changing it."
//
// On the stage above, one sync says the run answered at its terminals. At the mouse's point stands the row that was
// taken and then the room, and nothing else, in any frame; the scroller stands where it stood in every frame; the
// room is as tall as all the scroller shows; and a press there with no move, after the rest time, sends no answer.
// Then the mouse leaves the list for the page's heading: the room is let go at once, and the rows that are left are
// on his screen. (With the gate taken out of the drawing's settling, the row over the run stood at the mouse's point
// after the taking and took the press at rest: its item's screen stood there next. With the release at the mouse's
// leaving taken out, the room stood on, 239 px of it. The unit cases of test/ui/extent.test.ts hold both halves.)
//
// And the rows that the release brings into view came in no drawing and by no press of his, so each waits the rest
// time of a row that another hand moved (audit-60b, finding 2): the first answer of the last row that is left, which
// could be pressed before, cannot be pressed in the frame that lets the room go, nor for about 600 ms after it, and
// can again then. (With the screen's word to the list's stillness taken out, it could be pressed in that frame.)
test("aRunOfRowsTakenAtTheListsEndBringsNoRowUnderAMouseAtRestAndTheRoomGoesOnceTheMouseHasLeft", async ({ fresh, guard, browserName }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a mouse at rest");
  test.setTimeout(240_000);
  const stage = await aRunUnderAMouseAtRest(fresh, "still-run");
  const { page, scroller, rows, under, before, taken, kept, sent } = stage;
  try {
    await stage.takes();
    await expect(rows, "the rows that are left").toHaveCount(kept.length);
    // Past the rest time of a row that another hand moved: a press where the mouse rests, with no move.
    await page.waitForTimeout(HELD_REST_MS + 400);
    await pressAtRest(page);
    await page.waitForTimeout(500);
    const rested = await stage.states();
    expect([rested[0]?.under, rested[0]?.scrolled, rested[0]?.held], "the first frame read: the row the mouse rests on, the scroller where it was put, and no room").toEqual([under, before.scrolled, 0]);
    expect([...new Set(rested.map((one) => one.under))], "what stood at the mouse's point, frame by frame: the row hera took, and then the room").toEqual([under, "room"]);
    expect([...new Set(rested.map((one) => one.scrolled))], "where the scroller stood, frame by frame").toEqual([before.scrolled]);
    expect(rested.at(-1)?.held ?? 0, "the room, as tall as all the scroller shows: the rows that are left end above it").toBeGreaterThanOrEqual(before.shown);
    expect(sent, "the answers sent by the press at rest").toEqual([]);
    // From here on, each frame: the room's height, and whether the first answer of the last row that is left can be pressed.
    await page.evaluate(({ name, id }) => {
      const frames: { t: number; held: number; pressed: boolean | null }[] = [];
      Reflect.set(window, name, frames);
      const read = (): void => {
        if (Reflect.get(window, name) !== frames) return;
        const answer = document.querySelector('[data-testid="stream"] li[data-item="' + id + '"] [data-testid="row-action"][data-action="answer:1"]');
        const now = { t: Math.round(performance.now()), held: Math.round(document.querySelector('[data-testid="stream"] > .stream-held')?.getBoundingClientRect().height ?? -1),
          pressed: answer instanceof HTMLButtonElement ? !answer.disabled : null };
        const last = frames.at(-1);
        if (last === undefined || last.held !== now.held || last.pressed !== now.pressed) frames.push(now);
        requestAnimationFrame(read);
      };
      requestAnimationFrame(read);
    }, { name: HELD_ANSWER, id: kept.at(-1) ?? "" });
    await page.waitForTimeout(100);
    // The mouse leaves the list for the page's heading: the room is let go, and the rows that are left are on his screen.
    await stage.leaves();
    await expect.poll(() => scroller.evaluate((one) => one.querySelector(".stream-held")?.getBoundingClientRect().height ?? -1), "the room, once the mouse has left the list").toBe(0);
    const after = await scroller.evaluate((one) => ({ scrolled: one.scrollTop, range: one.scrollHeight - one.clientHeight }));
    expect(after.scrolled, "the scroller came back to what the list holds").toBeLessThan(before.scrolled);
    expect(after.scrolled, "and stands within it").toBeLessThanOrEqual(after.range);
    await expect(rowOf(page, kept.at(-1) ?? ""), "the last of the rows that are left, on his screen").toBeInViewport();
    expect(sent, "the answers sent in all").toEqual([]);
    // The rows that came into view wait their rest time, from the frame that let the room go.
    await page.waitForTimeout(HELD_REST_MS + 900);
    const frames = await page.evaluate((name) => {
      const read: unknown = Reflect.get(window, name);
      Reflect.set(window, name, null);
      return Array.isArray(read) ? (read as { t: number; held: number; pressed: boolean | null }[]).map((one) => ({ ...one })) : [];
    }, HELD_ANSWER);
    const gone = frames.findIndex((one) => one.held === 0), again = frames.findIndex((one, place) => place > gone && one.pressed === true);
    expect([frames[0]?.pressed, frames[0]?.held === 0], "before the mouse left: the answer can be pressed, and the room stands").toEqual([true, false]);
    expect([gone > 0, frames[gone]?.pressed], "the frame that let the room go, and whether the answer can be pressed in it").toEqual([true, false]);
    expect(again, "a frame in which the answer can be pressed again").toBeGreaterThan(gone);
    const waited = (frames[again]?.t ?? 0) - (frames[gone]?.t ?? 0);
    expect([waited >= HELD_REST_MS - 100, waited <= HELD_REST_MS + 600], "the answer waited its rest time and no more: " + String(waited) + " ms").toEqual([true, true]);
    await takeSelectReports(guard, browserName, 1);
  } finally {
    await stage.ends();
  }
});

// audit-60b's finding 1, fixed 2026-12-19 (CC-217), by the auditor's probes P3 and P4: a sheet opened and shut over a
// mouse at rest. An engine tells the list that the mouse left it as the sheet, a dialog over the whole page, comes to
// stand under the mouse, though the mouse has not moved. The screen took that for his leaving: with the room held
// under the mouse (the case above), the room was let go under the sheet, and when the sheet was shut the row over
// the run stood under the mouse, live; a press at rest then opened its item (in three engines, eight runs of eight;
// Chromium tells of the leaving as the sheet opens, Firefox some 20 ms on, and WebKit while the list still reads as
// hovered, so that the room went in the drawing that took the sheet away). A mouse that has not moved rests where
// it was: its leaving for something the page draws over the list is none of his (`leftByHisHand` of
// src/core/stream/pointers.ts; `unaimedByLeaving` of src/ui/stream/StreamScreen.tsx).
//
// On the stage above, the run is taken and the room stands under the mouse. He presses the sheet's key, the sheet
// stands for a second and a half, past any rest time, and Escape shuts it. In every frame the scroller stands where
// it stood and the room is as tall as all the scroller shows, the frames under the sheet among them; at the mouse's
// point, in the frames with no sheet, stands the row hera took and then the room, and nothing else; and a press at
// rest, a rest time after the sheet has gone, sends nothing and leaves the page on the list. Then the sheet is
// opened again and the mouse moves under it to the page's heading, out of the place the list shows: a leaving of
// his that no engine tells the list of, which believes the mouse gone since the sheet came. The room is let go all
// the same, since the mouse is followed over the page from the sheet's coming. (With that following taken out, the
// room stood on.)
for (const [name, key, sheet] of [
  ["theKeyMapOpenedAndShutOverAMouseAtRestLetsNoRoomGoAndBringsNoRowUnderIt", "?", '[data-testid="sheet"][data-sheet="keys"]'],
  ["thePaletteOpenedAndShutOverAMouseAtRestLetsNoRoomGoAndBringsNoRowUnderIt", "Meta+k", '[data-testid="sheet"][data-sheet="palette"]'],
] as const) {
  test(name, async ({ fresh, guard, browserName }, info) => {
    test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a mouse at rest");
    test.setTimeout(240_000);
    const stage = await aRunUnderAMouseAtRest(fresh, "still-sheet");
    const { page, scroller, under, before, sent } = stage;
    try {
      await stage.takes();
      await page.waitForTimeout(400);
      await page.keyboard.press(key);
      await expect(page.locator(sheet), "the sheet, over the list").toBeVisible();
      await page.waitForTimeout(1_500);
      await page.keyboard.press("Escape");
      await expect(page.locator(sheet), "the sheet, shut").toHaveCount(0);
      await page.waitForTimeout(HELD_REST_MS + 400);
      await pressAtRest(page);
      await page.waitForTimeout(800);
      const seen = await stage.states();
      expect(seen.some((one) => one.under === "sheet"), "whether a frame was read with the sheet open").toBe(true);
      expect([...new Set(seen.filter((one) => one.under !== "sheet").map((one) => one.under))], "what stood at the mouse's point in the frames with no sheet: the row hera took, and then the room")
        .toEqual([under, "room"]);
      expect([...new Set(seen.map((one) => one.scrolled))], "where the scroller stood, frame by frame, under the sheet too").toEqual([before.scrolled]);
      const room = seen.findIndex((one) => one.under === "room");
      expect(seen.slice(room).filter((one) => one.held < before.shown).map((one) => String(one.t) + " ms: " + one.under + ", a room of " + String(one.held)),
        "the frames, from the room's first, in which the room is less than all the scroller shows").toEqual([]);
      expect([sent, await page.getByTestId("app").getAttribute("data-route")], "what the press at rest sent, and the page's route after it").toEqual([[], "stream"]);
      // And his own leaving while a sheet stands over the list, of which the list itself hears nothing: the sheet again, and the mouse moved
      // under it to the page's heading, out of the place the list shows. The room goes, since nothing rests on the list any more.
      await page.keyboard.press(key);
      await expect(page.locator(sheet), "the sheet, over the list again").toBeVisible();
      await page.waitForTimeout(300);
      expect(await scroller.evaluate((one) => one.querySelector(".stream-held")?.getBoundingClientRect().height ?? -1), "the room, the sheet open again over the mouse at rest").toBeGreaterThanOrEqual(before.shown);
      await stage.leaves();
      await expect.poll(() => scroller.evaluate((one) => one.querySelector(".stream-held")?.getBoundingClientRect().height ?? -1), "the room, once the mouse has left the place of the list under the sheet").toBe(0);
      await page.keyboard.press("Escape");
      await expect(page.locator(sheet), "the sheet, shut again").toHaveCount(0);
      expect(sent, "the answers sent in all").toEqual([]);
      await takeSelectReports(guard, browserName, 1);
    } finally {
      await stage.ends();
    }
  });
}

// audit-60c's finding 2, by its probes c2b: his leaving of the window itself while a sheet stands over the list. The
// mouse rests on the room, the key map comes to stand under it, and the list is told that the mouse left it for the
// sheet, which is no leaving of his (the cases above). Then the mouse goes off the window in one move from where it
// rested, through the window's side or through its foot, so that the last point the page heard of is inside the place
// the list shows: no move over the page says that he left, and the list, which was told of a leaving already, hears
// nothing more. Only the window's own word that the mouse went to nothing of the page says so (`wentOff` of
// src/ui/stream/StreamScreen.tsx), and at it the room is let go, as at any leaving of his. The case reads what the
// list itself was told, the one leaving for the sheet, so that it holds the window's word and no other. (With that
// listener taken out the room stood on under a mouse that was no longer over the window, a screen of blank room, 239 or
// 240 px of it, until the mouse came back: the four cases above pass without it, as audit-60c found.)
const LIST_LEFT = "__stillListLeft";
for (const [name, dx, dy] of [
  ["aMouseThatLeavesTheWindowThroughItsSideUnderTheKeyMapHasLeftTheListAndTheRoomGoes", -400, 0],
  ["aMouseThatLeavesTheWindowThroughItsFootUnderTheKeyMapHasLeftTheListAndTheRoomGoes", 0, 600],
] as const) {
  test(name, async ({ fresh, guard, browserName }, info) => {
    test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a mouse at rest");
    test.setTimeout(240_000);
    const stage = await aRunUnderAMouseAtRest(fresh, "still-off");
    const { page, scroller, at, before, sent } = stage;
    const sheet = page.locator('[data-testid="sheet"][data-sheet="keys"]');
    const roomNow = (): Promise<number> => scroller.evaluate((one) => one.querySelector(".stream-held")?.getBoundingClientRect().height ?? -1);
    try {
      await stage.takes();
      await page.waitForTimeout(400);
      expect(await roomNow(), "the room, under the mouse at rest").toBeGreaterThanOrEqual(before.shown);
      // From here on, each leaving that an engine tells the list itself of: what it says the mouse went to.
      await page.evaluate((kept) => {
        const told: string[] = [];
        Reflect.set(window, kept, told);
        const root = document.querySelector('[data-testid="stream"]');
        window.addEventListener("pointerleave", (event) => {
          if (event.target !== root) return;
          const to = event.relatedTarget;
          told.push(to === null ? "nothing of the page" : to instanceof Element && to.closest("dialog") !== null ? "the sheet" : "something else of the page");
        }, { capture: true });
      }, LIST_LEFT);
      const told = (): Promise<string[]> => page.evaluate((kept) => [...(Reflect.get(window, kept) as string[])], LIST_LEFT);
      await page.keyboard.press("?");
      await expect(sheet, "the key map, over the list").toBeVisible();
      // The engine says so at a time of its own: at the sheet's coming, or a fifth of a second on (WebKit).
      await expect.poll(told, "what the list was told the mouse left it for, the key map open over it").toEqual(["the sheet"]);
      await page.waitForTimeout(300);
      expect(await roomNow(), "the room, under the key map and the mouse at rest").toBeGreaterThanOrEqual(before.shown);
      // Off the window in one move, from the point where it rested: the point it goes to is outside the window, so that the window hears no
      // move over the page, and only its word that the mouse went to nothing of it (audit-62, I3).
      const size = page.viewportSize(), off = { x: at.x + dx, y: at.y + dy };
      expect(size !== null && (off.x < 0 || off.x >= size.width || off.y < 0 || off.y >= size.height), "whether the point the mouse goes to is off the window: " + JSON.stringify({ off, size })).toBe(true);
      await page.mouse.move(off.x, off.y);
      await expect.poll(roomNow, "the room, once the mouse has left the window under the key map").toBe(0);
      expect(await told(), "what the list itself was told in all: the leaving for the sheet, and nothing of his own").toEqual(["the sheet"]);
      const after = await scroller.evaluate((one) => ({ scrolled: one.scrollTop, range: one.scrollHeight - one.clientHeight }));
      expect([after.scrolled < before.scrolled, after.scrolled <= after.range], "whether the scroller came back to what the list holds, and stands within it").toEqual([true, true]);
      await page.keyboard.press("Escape");
      await expect(sheet, "the key map, shut").toHaveCount(0);
      await page.waitForTimeout(500);
      expect([await roomNow(), sent, await page.getByTestId("app").getAttribute("data-route")], "the room once the key map is shut, the answers sent, and the page's route").toEqual([0, [], "stream"]);
      await takeSelectReports(guard, browserName, 1);
    } finally {
      await stage.ends();
    }
  });
}

// The same hole for the rows of what was, which is older than the room's (audit-60b's P8, alike at dda5e257 and after
// it): hera takes the row under the mouse at rest, which has a row after it, so it stands as a row of what was for as
// long as the mouse rests on it (J117, J147). With the key map opened over it the screen took the engine's word for
// his leaving and let the row go under the sheet; when the sheet was shut the row after it stood under the mouse,
// and a press at rest answered it. Now the row of what was stands through the sheet, at the mouse's point in every
// frame with no sheet; a press at rest a rest time after the sheet has gone sends no answer; and the row goes when the
// mouse leaves the list by a move of his.
test("aRowOfWhatWasStandsUnderAMouseAtRestThroughTheKeyMapAndAPressAtRestAnswersNoRowAfterIt", async ({ fresh, guard, browserName }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a mouse at rest");
  test.setTimeout(240_000);
  const stage = await aRunUnderAMouseAtRest(fresh, "still-was");
  const { page, under, before, taken, sent } = stage;
  try {
    const id = under.slice("row ".length);
    expect(taken.indexOf(id), "the row under the mouse has a row after it").toBeLessThan(taken.length - 1);
    await stage.takes([id]);
    await expect(wasRow(page, id), "the row of what was, under the mouse").toHaveCount(1);
    await page.waitForTimeout(HELD_REST_MS + 400);
    await page.keyboard.press("?");
    const sheet = page.locator('[data-testid="sheet"][data-sheet="keys"]');
    await expect(sheet, "the key map, over the list").toBeVisible();
    await page.waitForTimeout(1_500);
    await page.keyboard.press("Escape");
    await expect(sheet, "the key map, shut").toHaveCount(0);
    await page.waitForTimeout(HELD_REST_MS + 400);
    await pressAtRest(page);
    await page.waitForTimeout(800);
    const seen = await stage.states();
    expect(seen.some((one) => one.under === "sheet"), "whether a frame was read with the sheet open").toBe(true);
    expect([...new Set(seen.filter((one) => one.under !== "sheet").map((one) => one.under))], "what stood at the mouse's point in the frames with no sheet: the row, and then the same row as a row of what was")
      .toEqual([under, "was " + id]);
    expect([...new Set(seen.map((one) => one.scrolled))], "where the scroller stood, frame by frame, under the sheet too").toEqual([before.scrolled]);
    expect([sent, await page.getByTestId("app").getAttribute("data-route")], "what the press at rest sent, and the page's route after it").toEqual([[], "stream"]);
    await expect(wasRow(page, id), "the row of what was, after the press").toHaveCount(1);
    // His own leaving, after the sheet: the row of what was goes, as it does when a mouse leaves the list.
    await stage.leaves();
    await expect(wasRow(page, id), "the row of what was, once the mouse has left the list").toHaveCount(0);
    expect(sent, "the answers sent in all").toEqual([]);
    await takeSelectReports(guard, browserName, 1);
  } finally {
    await stage.ends();
  }
});

// audit-60c's finding 4: a sheet of an item's screen over the list. Beside a detail the list and the item's screen
// are two panes, and the item's own sheets, Reply among them, are dialogs over the whole page as the key map is
// (src/ui/item/Sheet.tsx): their backdrop lies over the list, and an engine tells the list that the mouse left it
// when one comes to stand under a mouse at rest there. The position's judgment names no layer, and holds for these
// as for the key map: the row of what was under the mouse stands through the sheet.
//
// In the desktop window, eight risky polls of the test's own are the list, the screen of one of them stands in the
// pane beside it, and the mouse rests on the list's fifth row. One sync says that row answered at its terminal: it
// has rows after it, and stands as a row of what was. R, which is the item's Reply beside the list, opens the Reply
// sheet of the poll in the pane; it stands eleven seconds, past a tick of the list's own clock, which draws the list
// again under the sheet, and Escape shuts it. At the mouse's point, in the
// frames with no sheet, stands the row and then the same row as a row of what was, and nothing else; a press at rest
// a rest time after the sheet has gone sends nothing and opens no other item (the row that would come up is the
// sixth, whose own control would stand under the mouse); and the row of what was goes when the mouse leaves the list
// by a move of his. (With the leaving's judgment taken out, the sixth row stood at the mouse's point once the sheet
// had gone, and the press at rest opened its item in the pane.)
test("aRowOfWhatWasStandsUnderAMouseAtRestThroughASheetOfTheItemsScreenBesideTheList", async ({ fresh, guard, browserName }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a mouse at rest, and an item's screen beside the list");
  test.setTimeout(240_000);
  await answerDialogInThePane();
  const { page } = await pairIn(fresh, uniqueName("still-item-sheet"));
  const sample = objectOf(JSON.parse(fixture("c17-poll")) as unknown);
  const poll = async (n: number, over: Record<string, unknown> = {}): Promise<Record<string, unknown>> => {
    const router = n.toString(16).padStart(12, "d");
    const item = { ...sample, id: "qna:" + router, tag: n.toString(16).padStart(16, "d"), since: new Date(Date.now() + n * 1_000).toISOString(),
      native: { ...objectOf(sample["native"]), router_id: router }, risk: { level: "risky", rule: null, context_word: null }, ...over };
    return { ...item, display_digest: await digestOf({ item }) };
  };
  // The first poll is one that his words can answer (the sample's own Reply is the pane's), so that its screen has a Reply.
  const replied = { escapes: { ...objectOf(sample["escapes"]), reply: { enabled: true, via: "router-text", reason: null } } };
  const shown = await Promise.all([1, 2, 3, 4, 5, 6, 7, 8].map((n) => poll(n, n === 1 ? replied : {})));
  const ids = shown.map((item) => String(item["id"]));
  const first = await poll(0, { risk: { level: "routine", rule: null, context_word: null } });
  const sent: string[] = [];
  page.on("request", (request) => {
    const found = /\/v1\/items\/([^/]+)\/answer$/.exec(new URL(request.url()).pathname);
    if (request.method() === "POST" && found !== null) sent.push(decodeURIComponent(found[1] ?? ""));
  });
  let end = await join(page, [first, ...shown]);
  try {
    await openStream(page);
    await expect(rowOf(page, ids[7] ?? "")).toBeVisible({ timeout: ROW_WAIT_MS });
    await page.getByTestId("filter-open").click();
    await page.locator('[data-testid="filter-kind"][data-kind="poll"]').check();
    await page.getByTestId("filter-risky").check();
    await page.getByTestId("filter-done").click();
    const rows = page.locator('[data-testid="stream"] [data-testid="row"]');
    await expect(rows, "the list, filtered to the test's eight polls").toHaveCount(8, { timeout: ROW_WAIT_MS });
    // The first poll's screen, in the pane beside the list: the list stands as it was.
    const shownId = await open(page, rowOf(page, ids[0] ?? ""));
    await expect(rows, "the list, beside the item's screen").toHaveCount(8);
    // The fifth row of the list as it stands, and the row after it, which would come up under the mouse if the fifth went.
    const listed = await order(page), id = listed[4] ?? "", after = listed[5] ?? "";
    expect([listed.length, shownId === id || shownId === after], "the rows of the list, and whether the item in the pane is one of the two").toEqual([8, false]);
    const box = await rowOf(page, id).boundingBox();
    if (box === null) throw new Error("the fifth row has no box");
    const at = { x: box.x + ROW_START.x, y: box.y + ROW_START.y };
    await page.mouse.move(at.x, at.y - 8);
    await page.mouse.move(at.x, at.y, { steps: 3 });
    await waitedOut(page, LIST_SETTLE_MS);
    // From here on, each frame: what stands at the mouse's point, said once for as long as it is so; `sheet` while a dialog is open.
    await page.evaluate(({ name: kept, point }) => {
      const states: string[] = [];
      Reflect.set(window, kept, states);
      const read = (): void => {
        if (Reflect.get(window, kept) !== states) return;
        const hit = document.elementFromPoint(point.x, point.y);
        if (hit?.closest('[data-testid="cover"]') != null) {
          requestAnimationFrame(read);
          return;
        }
        const row = hit?.closest("li[data-item]") ?? null, was = hit?.closest("li[data-was]") ?? null;
        const now = document.querySelector("dialog[open]") !== null ? "sheet" : row !== null ? "row " + (row.getAttribute("data-item") ?? "") : was !== null ? "was " + (was.getAttribute("data-was") ?? "")
          : hit === null ? "nothing" : hit.tagName.toLowerCase() + "." + hit.className;
        if (states.at(-1) !== now) states.push(now);
        requestAnimationFrame(read);
      };
      requestAnimationFrame(read);
    }, { name: POINT_STATES, point: at });
    const states = (): Promise<string[]> => page.evaluate((kept) => [...(Reflect.get(window, kept) as string[])], POINT_STATES);
    // One sync says the fifth poll answered at its terminal, and every other row as it is.
    const gone = { state: "resolved_elsewhere", stream: null, rev: 2, reason: { code: "answered_in_pane", text: "Answered in the pane", at: new Date().toISOString() } };
    const place = ids.indexOf(id);
    const answered = await poll(place + 1, { ...gone, since: shown[place]?.["since"] });
    await end();
    end = await join(page, [first, ...shown.filter((item) => item["id"] !== id), answered]);
    await setVisibility(page, "hidden");
    await setVisibility(page, "visible");
    await expect(rowOf(page, id), "the row hera took").toHaveCount(0, { timeout: ROW_WAIT_MS });
    await expect(wasRow(page, id), "the row of what was, under the mouse").toHaveCount(1);
    await page.waitForTimeout(HELD_REST_MS + 400);
    // R is the item's Reply, beside the list: its sheet is a dialog over the whole page.
    const sheet = page.locator('[data-testid="sheet"][data-sheet="reply"]');
    await page.keyboard.press("r");
    await expect(sheet, "the Reply sheet of the item's screen, over the page").toBeVisible();
    expect(await page.evaluate((point) => document.elementFromPoint(point.x, point.y)?.closest("dialog") !== null, at), "whether the sheet's dialog stands at the mouse's point, over the list").toBe(true);
    // Past a tick of the list's own clock (AGE_TICK_MS of src/ui/stream/StreamScreen.tsx), so that the list is drawn again under the sheet: an item's sheet
    // that opens and shuts draws the item's screen and not the list, and the list lets go of rows only in a drawing of its own or at a pointer's word.
    await page.waitForTimeout(11_000);
    await page.keyboard.press("Escape");
    await expect(sheet, "the Reply sheet, shut").toHaveCount(0);
    await page.waitForTimeout(HELD_REST_MS + 400);
    await pressAtRest(page);
    await page.waitForTimeout(800);
    const seen = await states();
    expect(seen.includes("sheet"), "whether a frame was read with the sheet open").toBe(true);
    expect([...new Set(seen.filter((one) => one !== "sheet"))], "what stood at the mouse's point in the frames with no sheet: the row, and then the same row as a row of what was (the row after it is " + after + ")")
      .toEqual(["row " + id, "was " + id]);
    expect([sent, await page.getByTestId("item").getAttribute("data-item")], "what the press at rest sent, and the item in the pane beside the list").toEqual([[], shownId]);
    await expect(wasRow(page, id), "the row of what was, after the press").toHaveCount(1);
    // His own leaving, for the page's heading: the row of what was goes.
    const heading = await page.getByTestId("stream-title").boundingBox();
    if (heading === null) throw new Error("the page's heading has no box");
    await page.mouse.move(heading.x + heading.width / 2, heading.y + heading.height / 2, { steps: 4 });
    await expect(wasRow(page, id), "the row of what was, once the mouse has left the list").toHaveCount(0);
    expect(sent, "the answers sent in all").toEqual([]);
    await takeSelectReports(guard, browserName, 1);
  } finally {
    await page.evaluate((kept) => { Reflect.set(window, kept, null); }, POINT_STATES).catch(() => undefined);
    await end();
  }
});

// The same rule on an item's own page (src/ui/item/Panel.tsx, `kept.seen`): an option he can see is never moved,
// relabelled or taken from under him. Until 2026-12-03 an item whose question was answered at its terminal while he
// read it lost its options in one drawing, and the panel was laid out anew around the line that took their place:
// the first control of the bar stood 107 px lower. Here a question changes under the same id while its page is open
// (`aPollThatChanges`). Every control of the panel stands where it stood in every frame, with the words it had, disabled; what
// the bar says now is laid over the screen's head and reaches no control; and his own press there, Show new version,
// brings the new question.
test("anItemsOptionsStandAsTheyWereWhenItsQuestionChangesAndTheNewOnesComeAtHisPress", async ({ fresh }) => {
  test.setTimeout(240_000);
  const { page } = await pairIn(fresh, uniqueName("still"));
  await openStream(page);
  const asked = await aPollThatChanges(page);
  try {
    await open(page, rowOf(page, asked.id));
    const options = page.getByTestId("panel").getByTestId("option");
    await expect(options.first()).toBeEnabled({ timeout: ROW_WAIT_MS });
    const first = await options.allTextContents();
    const end = await watchPanel(page);
    await asked.changes();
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
    // His own press takes the new version: the new question's options, his to answer.
    await changed.click();
    await expect(page.getByTestId("item-was")).toHaveCount(0);
    await expect(options.first()).toBeEnabled({ timeout: ROW_WAIT_MS });
    expect(await options.allTextContents(), "the new question's options").not.toEqual(first);
  } finally {
    await asked.end();
  }
});

// And an item answered at its terminal while he reads it: its options stand as they were, disabled, and the line it
// closed on with its Next is over the screen's head.
test("anItemsOptionsStandAsTheyWereWhenHeraTakesItAndItsLineIsOverTheScreensHead", async ({ fresh }) => {
  test.setTimeout(240_000);
  openForm("dev-menu");
  // Another question stands: beside an Inbox that lists nothing the pane is clear (J126).
  openForm("dev-permission");
  const { page } = await pairIn(fresh, uniqueName("still"));
  await atTheList(page);
  await expect(question(page, "dev-permission")).toBeVisible({ timeout: ROW_WAIT_MS });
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

// An answer after which nothing comes (J223, the owner's word of 2026-12-14: "it holds me while it sends the answer
// until it shows me the next question. It should always instantly show me the next question"). At his press the list's
// top row stands in the item's place, on its own screen, in one column as beside the list, and no list comes by itself.
// The options that came wait their settle time, so that a second press where he pressed, 150 ms after the first,
// answers nothing; with the fleet's loop held still the screen is the same item's 16 s later, past the time that a
// form's step used to stand for its next one; and one press on its option then answers it.
test("anAnswerShowsTheListsTopRowAtHisPressAndNoListComesByItself", async ({ fresh }) => {
  test.setTimeout(240_000);
  const phone = test.info().project.name.includes("phone");
  // From his press on the option to the second press at the same point: inside the settle time of the item that came.
  const SECOND_PRESS_MS = 150;
  // How long a form's step stood for its next one until J223, and a second.
  const STEP_STOOD_MS = 16_000;
  await answerMenuInThePane();
  openForm("dev-menu");
  let held = false;
  try {
    const { page } = await pairIn(fresh, uniqueName("still"));
    const sent: string[] = [];
    page.on("request", (request) => {
      const found = /\/v1\/items\/([^/]+)\/answer$/.exec(new URL(request.url()).pathname);
      if (request.method() === "POST" && found !== null) sent.push(decodeURIComponent(found[1] ?? ""));
    });
    await openStream(page);
    // A poll of another session's, asked after dev-menu's question: the newest of the questions, which is the list's top row once the list is opened anew.
    const poll = "ask:" + declare("dev-prose", ["--ask", "Is this the item that stands where he pressed?", ...KEEP_OR_NOT]);
    scan();
    await expect(rowOf(page, poll)).toBeVisible({ timeout: ROW_WAIT_MS });
    await question(page, "dev-menu").waitFor({ timeout: ROW_WAIT_MS });
    await page.waitForTimeout(SECOND_WORD_MS);
    await openListAnew(page);
    await expect(rowOf(page, poll)).toBeVisible({ timeout: ROW_WAIT_MS });
    const menu = (await question(page, "dev-menu").getAttribute("data-item")) ?? "";
    const rows = await listedIds(page);
    expect([nextOf(rows, menu), rows.includes(menu)], "the poll is the list's top row, and dev-menu's question is a row under it: " + rows.join(" ")).toEqual([poll, true]);
    await open(page, question(page, "dev-menu"));
    const item = page.getByTestId("item"), first = page.getByTestId("panel").getByTestId("option").first();
    await first.waitFor();
    await page.waitForTimeout(1_000);
    const box = await first.boundingBox();
    if (box === null) throw new Error("the first option has no box");
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    // In the page: each press as it comes down, with its time, the item on screen, and what stood under it.
    await page.evaluate(() => {
      const kept: [number, string][] = [];
      Reflect.set(window, "__stillTaps", kept);
      window.addEventListener("pointerdown", (event) => {
        const control = document.elementFromPoint(event.clientX, event.clientY)?.closest("button") ?? null;
        const shown = document.querySelector('[data-testid="item"]')?.getAttribute("data-item") ?? "no item";
        kept.push([performance.now(), shown + " " + (control?.getAttribute("data-testid") ?? "no control") + (control !== null && control.disabled ? " disabled" : "")]);
      }, { capture: true });
    });
    const taps = (): Promise<[number, string][]> => page.evaluate(() => Reflect.get(window, "__stillTaps") as [number, string][]);
    const press = async (): Promise<void> => {
      if (phone) await page.touchscreen.tap(x, y);
      else {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.up();
      }
    };
    // No pass of the fleet's loop meanwhile, so that nothing comes.
    pauseLoop();
    held = true;
    // His answer, and a second press at the same point inside the settle time of what came.
    await press();
    await page.waitForTimeout(SECOND_PRESS_MS);
    await press();
    await expect.poll(() => sent, "his answer").toEqual([menu]);
    // The list's top row stands in the item's place, on its own screen: no list came, and beside the list the pane is not clear.
    await expect(item, "the list's top row, at his press").toHaveAttribute("data-item", poll);
    await expect(item).toHaveAttribute("data-bar", "options");
    if (phone) await expect(page.getByTestId("stream"), "in one column no list stands in the item's place").toBeHidden();
    const made = await taps(), gap = Math.round((made[1]?.[0] ?? 0) - (made[0]?.[0] ?? 0));
    expect(made[0]?.[1], "what his first press landed on").toBe(menu + " option");
    test.skip(gap >= SETTLE_MS - 40, "the second press came " + String(gap) + " ms after the first: this machine cannot press inside the settle time now");
    // The second press met the item that came, its option waiting or nothing of it under the point: it answered nothing.
    expect(made[1]?.[1], "what a second press " + String(gap) + " ms after his answer landed on").toMatch(new RegExp("^" + poll + " (option disabled|no control)$"));
    await page.waitForTimeout(1_500);
    expect(sent, "what the two presses sent").toEqual([menu]);
    // Past the time that a step used to stand: the same item, and nothing came by itself.
    await page.waitForTimeout(STEP_STOOD_MS);
    await expect(item, "the screen " + String(STEP_STOOD_MS) + " ms on").toHaveAttribute("data-item", poll);
    if (phone) await expect(page.getByTestId("stream")).toBeHidden();
    expect(sent, "nothing was sent meanwhile").toEqual([menu]);
    // And the item is his to answer: one press on its option.
    await option(page, "A").click();
    await expect.poll(() => sent, "his answer to the item that came").toEqual([menu, poll]);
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
// of which the fleet has none (dev-permission's, its one risky poll, is answered first), so that it hides every row: the pane is
// clear. The title keeps the whole number, and the filter's bar says what it hides.
test("aFilterThatHidesEveryRowLeavesThePaneClearAsAtAnEmptyInbox", async ({ fresh, guard, browserName }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the projects that draw the list beside the item");
  test.setTimeout(240_000);
  await answerMenuInThePane();
  await answerDialogInThePane();
  openForm("dev-menu");
  try {
    const { page } = await pairIn(fresh, uniqueName("still"));
    await page.setViewportSize({ width: 1280, height: 350 });
    await openStream(page);
    const menu = question(page, "dev-menu"), item = page.getByTestId("item"), rows = page.locator('[data-testid="stream"] [data-testid="row"]');
    await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
    const id = await open(page, menu);
    await expect(item).toHaveAttribute("data-item", id);
    const listed = await rows.count();
    const scroller = page.locator('[data-testid="stream"]').locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " scroll ")][1]');
    await scroller.evaluate((one) => { one.scrollTop = one.scrollHeight; });
    await expect.poll(() => scroller.evaluate((one) => one.scrollTop)).toBeGreaterThan(0);
    // The polls that are risky: no row of the list is one.
    await page.getByTestId("filter-open").click();
    await page.locator('[data-testid="filter-kind"][data-kind="poll"]').check();
    await page.getByTestId("filter-risky").check();
    await expect(rows, "the rows the list shows under the filter").toHaveCount(0);
    await expect.poll(() => page.locator('[data-testid="stream"] > .stream-held').evaluate((one) => one.getBoundingClientRect().height),
                      { message: "empty list keeps no blank held room" }).toBe(0);
    // The open desktop panel itself can extend the scroller past the bar, independently of the held room.
    // Close it before asserting where the filter status rests in the empty list.
    await page.getByTestId("filter-done").click();
    await expect(page.getByTestId("filter-bar"), "empty list's filter status remains in view").toBeInViewport();
    await expect(page.getByTestId("filter-bar")).toContainText(String(listed) + " hidden");
    // The pane is clear, at the stream's own route; the title still counts what the Inbox lists.
    await expect(item, "the item, beside a list that shows nothing").toHaveCount(0, { timeout: 15_000 });
    await expect(page).toHaveURL(/\/stream$/);
    await expect(page.getByTestId("stream-title")).toHaveText(new RegExp("^Inbox " + String(listed) + "\\b"));
    // The filter cleared, the rows are back, and the pane stays as he left it.
    await page.getByTestId("filter-clear").click();
    await expect(rows).toHaveCount(listed);
    await expect(item).toHaveCount(0);
    // The filter was drawn once: WebKit's own reports for its four selects, and no other.
    await takeSelectReports(guard, browserName, 1);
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
//
// In chromium-phone the second tap comes no sooner than 400 ms after the first, some 800 ms after the row came up:
// Chromium counts a second tap at one point within its double-tap interval as a double click (the click's `detail`
// is 2 at a gap of 250 ms and 1 at 400 and at 700, measured on a blank page with the suite's browsers; WebKit's is
// 1 always), and the stillness takes no later click of a double click, so that a tap at 700 ms, under 300 ms after
// the refused one, sent nothing there. Chromium with a finger is the stricter by that count, and no rule of the
// stillness is changed for it (the lead's word of 2026-12-04).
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
    // In Chromium it is besides no sooner than 400 ms after the first, which its count would else make the second click of a double click.
    await live(at + (info.project.name.startsWith("chromium") ? Math.max(700, (first?.[0] ?? 0) + 400) : 700));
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
