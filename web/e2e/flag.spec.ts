// The flag on a session (John's J272 of 2026-12-23: "I don't want to see any
// notifications about it again in Agent Inbox until I have dealt with it at
// the computer. [...] it shows up with a tiny little flag emoji [...] in the
// list of active sessions. [...] The only way that the flag clears is if the
// session advances forward because of my interactions with it back at home";
// CC-248, CC-249), in a browser against the real gateway and the fixture
// fleet: hera sets it, stamps the session's items, serves it on the fleet
// and clears it, and nothing of her is stood in but where a case says so.
//
// - From a row, its last act under a pointer that hovers and in the phone's
//   swipe: every row of the session is gone in the one drawing of the press,
//   no other row with them; what the session asks under the flag is no row;
//   the session has the mark in the Fleet; and the toggle on its own screen
//   takes the flag off, when what still waits is a row again.
// - From an item's screen, at the end of its head's first line, where it
//   moves nothing, and by S: on to the next item, and Undo brings back the
//   item and its row.
// - From a chat's screen, beside Done for now in the one row; and with his
//   words in its composer, where the bottom has Send, from the menu of its
//   bar and by S. The words stay there.
// - The session's own screen knows of the flag from his press on, inside the
//   hold, and `Unflag` there takes it back.
// - He answers the session's question at its terminal, or a session at rest
//   goes on by itself: the flag goes by what the agent then says (J275), and
//   the session's next question is a row. dev-prose and dev-menu keep their
//   flag as they ask, since hera reads no record of theirs and no listing
//   shows them at work then: what they ask under it stands for what a turn
//   that ran at the press asks yet.
// - No button of the page sends a flagged session anything (J274): its
//   question offers no answer, on its own screen, over its chat and in a
//   window that had it open; hera refuses a page that has not heard of the
//   flag; and what he writes in the chat goes, and takes the flag off.
// - The mark's coming and going moves nothing in the Fleet's list nor in the
//   summary under an empty Inbox. The fleet's `flagged_at` is stood in there,
//   so that the marks come and go where the test points.
// - Under a gateway without the flag, the one before CC-248, whose health
//   says no `session_flags`, it is offered nowhere: the page is served before
//   the gateway is switched. That word is taken out of hera's answers there.
//
// That a flagged session raises no notification is e2e/notify-here.spec.ts's,
// beside the other rules of what raises one.
//
// A case leaves no flag standing: each takes off what it set, also where it
// failed on its way (`unflagged`), since the run's one fleet and one gateway
// serve every file after it.
import type { BrowserContext, Locator, Page } from "@playwright/test";
import * as L from "../src/core/lines";
import { expect, isPhone, LIVE_WAIT_MS, pairIn, takeLines, test } from "./fixtures";
import { declaredPoll, PROSE, toTheStream } from "./support/appPage";
import { proseAsItBegan } from "./support/began";
import { answered, box, chatRow, openChat, pinnedOf, say } from "./support/chat";
import { readEnv } from "./support/env";
import { endOwnCall, later, MENU_OPEN, openForm, ownCall, paneKeys, paneText, scan } from "./support/fleet";
import { openFleet, openSession, sessionRow } from "./support/fleetPage";
import { uniqueName } from "./support/gateway";
import { boxes, glanceOf, lineOf, ownList, standIn } from "./support/glancePage";
import { ACT_WAIT_MS, actionsOf, cancelled, dump, HOLD_S, LIST_SETTLE_MS, listedIds, middleOf, nextOf, openItem, openStream, question, ROW_WAIT_MS, rowButton, rowOf, SETTLE_MS, swipe, waitedOut, watch,
  WRITE_ID, WRITE_WAIT_MS } from "./support/page";
import type { Watched } from "./support/page";

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

const MENU = "dev-menu", OWN = "dev-approve";
// The browser's own line in the console for an answer of hera's that refuses with 422.
const UNPROCESSABLE_LINE = "Failed to load resource: the server responded with a status of 422 (Unprocessable Content)";
// How long a case may take: a row's coming, a hold's end, and two reads of the fleet by the page, 30 s apart at the most.
const FLAG_TEST_MS = 300_000;
// How long hera's next answer to the page's read of the fleet may take to come and be drawn.
const NEXT_READ_MS = 75_000;
// How far a finger goes to leave a row's end buttons showing, short of a full swipe.
const PAST_THE_BUTTONS_PX = 120;
// How far a box may stand from where it stood and still be the same box, in CSS pixels.
const SAME_PX = 0.5;

const flagsOf = (id: string): string => "/v1/items/" + id + "/flag";
const line = (page: Page): Locator => page.getByTestId("strip-line"), undo = (page: Page): Locator => page.getByTestId("strip-undo");
// The mark of the row of the session `title` in the Fleet's list, and the toggle on a session's own screen.
const markOf = (page: Page, title: string): Locator => sessionRow(page, title).getByTestId("session-flag");
const toggle = (page: Page): Locator => page.getByTestId("detail-flag");

// Flag pressed on `row`, which has stood at its place for the list's settle time: the last act at its end, under the pointer, and in the phone's swipe.
async function flagOnRow(page: Page, row: Locator, phone: boolean): Promise<void> {
  await waitedOut(page, LIST_SETTLE_MS);
  if (!phone) {
    await row.hover();
    return rowButton(row, "flag").click();
  }
  const at = await box(row), lift = await swipe(row, at.x + at.width - 40, -PAST_THE_BUTTONS_PX);
  await lift();
  const acts = row.getByTestId("swipe-action");
  await expect(acts.last()).toHaveAttribute("data-action", "flag");
  await acts.last().tap();
}

// The flag on the session `title` as hera has taken it, whose hold is over: one held call for the item `id`, and nothing more to undo.
async function flagTaken(page: Page, seen: Watched, id: string, calls: number = 1): Promise<void> {
  await expect.poll(() => seen.responses("POST", flagsOf(id)).map((answer) => answer.status), { message: "hera took the flag", timeout: WRITE_WAIT_MS }).toEqual(Array.from({ length: calls }, () => 202));
  await expect(undo(page), "the hold is over").toHaveCount(0, { timeout: WRITE_WAIT_MS });
}

// The session `title` flagged no more, by the toggle on its own screen, where it reads Unflag.
async function unflagged(page: Page, title: string): Promise<void> {
  await openFleet(page);
  await openSession(page, title);
  await expect(toggle(page)).toBeVisible();
  if ((await toggle(page).textContent()) === L.unflagAction) await toggle(page).click();
  await expect(toggle(page)).toHaveText(L.flagAction, { timeout: WRITE_WAIT_MS });
}

// From now on, at each frame the page draws: the items whose rows its list shows, a row of what was among them, each list once as it changes. Read by the
// function that is given back, which ends it.
async function listsDrawn(page: Page): Promise<() => Promise<string[][]>> {
  await page.evaluate(() => {
    const log: { lists: string[][]; on: boolean } = { lists: [], on: true };
    Reflect.set(window, "__flagLists", log);
    const look = (): void => {
      if (!log.on) return;
      const now = [...document.querySelectorAll('[data-testid="row"]')].map((row) => row.getAttribute("data-item") ?? "was " + String(row.getAttribute("data-was")));
      if (log.lists.at(-1)?.join(" ") !== now.join(" ")) log.lists.push(now);
      requestAnimationFrame(look);
    };
    look();
  });
  return () => page.evaluate(() => {
    const log = Reflect.get(window, "__flagLists") as { lists: string[][]; on: boolean };
    log.on = false;
    return log.lists;
  });
}

test("aFlagOnARowTakesEveryRowOfItsSessionAtOnceAndWhatItAsksNextUntilHeTakesItOff", async ({ fresh }, info) => {
  test.setTimeout(FLAG_TEST_MS);
  const phone = isPhone(info), seen = watch(fresh);
  openForm(MENU);
  const { page } = await pairIn(fresh, uniqueName("flag"));
  await openStream(page, HOLD_S);
  await proseAsItBegan(page);
  // The session asks twice: a poll it declared, and its chat, which waits on him. Another session's question stands beside them.
  const poll = declaredPoll("Keep the fixture bench for " + info.project.name + "?"), chat = chatRow(page, PROSE);
  for (const one of [rowOf(page, poll), chat, question(page, MENU)]) await expect(one).toBeVisible({ timeout: ROW_WAIT_MS });
  const chatId = (await chat.getAttribute("data-item")) ?? "", session = chatId.slice("chat:".length);
  // Another page of his, which hears of it from hera alone.
  const other = await fresh.newPage();
  await openStream(other);
  await expect(rowOf(other, poll)).toBeVisible({ timeout: ROW_WAIT_MS });
  await page.bringToFront();
  let standing = false;
  try {
    await waitedOut(page, LIST_SETTLE_MS);
    const before = await listedIds(page), rest = before.filter((id) => id !== poll && id !== chatId), title = page.getByTestId("stream-title");
    expect([before.length - rest.length, rest.length > 0], "the session's two rows among others").toEqual([2, true]);
    await expect(title).toHaveText(new RegExp("^Inbox " + String(before.length) + "\\b"));
    const drawn = await listsDrawn(page);
    await flagOnRow(page, rowOf(page, poll), phone);
    standing = true;
    await expect(line(page)).toHaveText("Flagged \u00B7 " + PROSE);
    await expect(undo(page)).toBeVisible();
    await expect(title, "the number goes with the rows").toHaveText(new RegExp("^Inbox " + String(rest.length) + "\\b"));
    await flagTaken(page, seen, poll);
    expect(seen.bodies("POST", flagsOf(poll))).toEqual([{ write_id: expect.stringMatching(WRITE_ID), given_at: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/), hold_ms: HOLD_S * 1_000 }]);

    // Under the flag the session asks something new. hera sends it to the page, which keeps every item she gives it; and it is no row.
    const words = "Is the second bench free for " + info.project.name + "?";
    later(PROSE, words, { unposted: true });
    scan();
    await expect.poll(async () => (await dump(page)).includes(words), { message: "the page has what the session asked under the flag", timeout: ROW_WAIT_MS }).toBe(true);
    await page.waitForTimeout(1_000);
    const lists = await drawn();
    expect(lists.slice(0, 2), "both rows go in the one drawing of his press, and no other row with them").toEqual([before, rest]);
    expect(lists.slice(1).flat().filter((id) => id.includes(poll) || id.includes(chatId)), "no drawing after it has a row of the session").toEqual([]);
    for (const id of [poll, chatId]) await expect(rowOf(other, id), "nor has his other page").toHaveCount(0);

    // Where he sees it: the mark after the session's name in the Fleet, on that one row, and said in its name.
    await page.getByTestId("nav-fleet").click();
    await expect(markOf(page, PROSE)).toHaveText(L.flagMark, { timeout: NEXT_READ_MS });
    await expect(page.getByTestId("session-flag"), "no other session bears it").toHaveCount(1);
    expect(await sessionRow(page, PROSE).getByTestId("row-open").getAttribute("aria-label"), "the row's one control says it").toContain(", Flagged, " + PROSE + ",");
    // And the session's own screen, which says since when and what it does, and takes it off by one press.
    expect(await openSession(page, PROSE)).toBe(session);
    await expect(page.getByTestId("detail-flagged")).toHaveText(/^Flagged \d\d:\d\d\. Kept out of the Inbox until it goes on, or you write to it in its chat\.$/);
    await expect(toggle(page)).toHaveText("Unflag");
    await toggle(page).click();
    await expect(toggle(page)).toHaveText("Flag", { timeout: WRITE_WAIT_MS });
    await expect(page.getByTestId("detail-flagged")).toHaveCount(0);
    standing = false;
    expect(seen.bodies("POST", "/v1/sessions/" + session + "/flag")).toEqual([{ flagged: false, write_id: expect.stringMatching(WRITE_ID) }]);

    // What still waits is a row again, on both pages: the chat, with what the session asked meanwhile.
    await toTheStream(page);
    for (const one of [page, other]) await expect(rowOf(one, chatId)).toContainText(words, { timeout: ROW_WAIT_MS });
  } finally {
    await other.close();
    if (standing) await unflagged(page, PROSE);
  }
});

test("onAnItemsScreenFlagEndsTheHeadsFirstLineAndMovesNothingAndItsUndoBringsTheItemBack", async ({ fresh }, info) => {
  test.setTimeout(FLAG_TEST_MS);
  const phone = isPhone(info), seen = watch(fresh);
  openForm(MENU);
  const { page } = await pairIn(fresh, uniqueName("flagitem"));
  await openStream(page, HOLD_S);
  await expect(question(page, MENU)).toBeVisible({ timeout: ROW_WAIT_MS });
  await waitedOut(page, LIST_SETTLE_MS);
  const rows = await listedIds(page), id = await openItem(page, MENU), next = nextOf(rows, id), flag = page.getByTestId("item-flag");
  // The item's screen, or a chat's in its place where the pass came to a chat; none where the list has no other row.
  const shown = (): Promise<string | null> => page.evaluate(() => document.querySelector('[data-testid="item"], [data-testid="chat"]')?.getAttribute("data-item") ?? null);
  let standing = false;
  try {
    // At the end of the line that names the session, after everything it says, and inside the window; a control of a finger's size on a phone.
    await expect(flag).toHaveAttribute("aria-label", "Flag");
    await expect(flag).toBeInViewport({ ratio: 1 });
    const laid = await flag.evaluate((el) => {
      const head = el.closest('[data-testid="item-header"]')!, asker = head.querySelector('[data-testid="item-asker"]')!.getBoundingClientRect(), own = el.getBoundingClientRect();
      return { last: [...head.querySelectorAll("button")].at(-1) === el, after: own.left >= asker.right, oneLine: Math.abs((own.top + own.bottom) / 2 - (asker.top + asker.bottom) / 2) <= 1, size: Math.min(own.width, own.height) };
    });
    expect({ ...laid, size: laid.size >= (phone ? 44 : 24) }).toEqual({ last: true, after: true, oneLine: true, size: true });
    // It moves nothing: every part of the screen stands where it stands without it, measured inside one call, before the page draws again.
    const moved = await flag.evaluate((el, same) => {
      const parts = (): [string, number[]][] => [...document.querySelectorAll('[data-testid="item"] [data-testid]:not([data-testid="item-flag"])')].map((one) => {
        const at = one.getBoundingClientRect();
        // The line that Flag ends is as wide as what it says: its place and its height are what stands.
        return [one.getAttribute("data-testid") ?? "", [at.left, at.top, at.height]];
      });
      const button = el as HTMLElement, withIt = parts();
      button.style.display = "none";
      const without = parts();
      button.style.display = "";
      return withIt.flatMap(([name, was], at) => (was.every((value, n) => Math.abs(value - (without[at]?.[1][n] ?? Number.NaN)) <= same) ? [] : [name + ": " + JSON.stringify(was) + " / " + JSON.stringify(without[at]?.[1])]));
    }, SAME_PX);
    expect(moved, "what stands elsewhere without Flag").toEqual([]);

    // A press goes on to the next item, as Mark read does, and Undo brings this one back with its answers.
    const undone = async (calls: number, press: () => Promise<void>, back: () => Promise<void>): Promise<void> => {
      await waitedOut(page, SETTLE_MS);
      await press();
      standing = true;
      await expect.poll(shown, "the screen goes on to the next item").toBe(next);
      await expect(line(page)).toHaveText("Flagged \u00B7 " + MENU);
      await expect.poll(() => seen.responses("POST", flagsOf(id)).length, { message: "hera took the flag", timeout: WRITE_WAIT_MS }).toBe(calls);
      const hold = String((seen.responses("POST", flagsOf(id)).at(-1)?.json as { hold_id?: unknown } | undefined)?.hold_id);
      await back();
      await cancelled(seen, hold);
      standing = false;
      await expect.poll(shown, { message: "Undo brings the item back", timeout: WRITE_WAIT_MS }).toBe(id);
      await expect(page.getByTestId("item")).toHaveAttribute("data-bar", "options");
    };
    await undone(1, () => flag.click(), () => undo(page).click());
    // S and Z, where there is a keyboard.
    if (!phone) await undone(2, () => page.keyboard.press("s"), () => page.keyboard.press("z"));
    // Its row is back, and no session is flagged.
    await toTheStream(page);
    await expect(rowOf(page, id)).toBeVisible({ timeout: ROW_WAIT_MS });
    await openFleet(page);
    await expect(sessionRow(page, MENU)).toBeVisible();
    await expect(page.getByTestId("session-flag")).toHaveCount(0);
  } finally {
    if (standing) await unflagged(page, MENU);
  }
});

test("onAChatFlagStandsBesideDoneForNowAndTheChatIsLeft", async ({ fresh }, info) => {
  test.setTimeout(FLAG_TEST_MS);
  const phone = isPhone(info), seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("flagchat"));
  await openStream(page, HOLD_S);
  await proseAsItBegan(page);
  const chat = chatRow(page, PROSE);
  await expect(chat).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await chat.getAttribute("data-item")) ?? "";
  await openChat(page, PROSE);
  let standing = false;
  try {
    const done = page.getByTestId("done-for-now"), flag = page.getByTestId("chat-flag");
    await expect(flag).toHaveText("Flag");
    const [first, second] = [await box(done), await box(flag)];
    expect([second.x >= first.x + first.width, Math.abs(second.y - first.y) <= SAME_PX, Math.abs(second.height - first.height) <= SAME_PX], "one row, Flag after Done for now, each as high").toEqual([true, true, true]);
    await expect(flag).toBeInViewport({ ratio: 1 });
    await waitedOut(page, SETTLE_MS);
    await (phone ? flag.tap() : flag.click());
    standing = true;
    await expect(page.locator('[data-testid="chat"][data-item="' + id + '"]'), "the chat is left at the press").toHaveCount(0);
    await expect(line(page)).toHaveText("Flagged \u00B7 " + PROSE);
    await expect.poll(() => seen.responses("POST", flagsOf(id)).map((answer) => answer.status), { message: "hera took the flag", timeout: WRITE_WAIT_MS }).toEqual([202]);
    const hold = String((seen.responses("POST", flagsOf(id))[0]?.json as { hold_id?: unknown } | undefined)?.hold_id);
    await undo(page).click();
    await cancelled(seen, hold);
    standing = false;
    await toTheStream(page);
    await expect(rowOf(page, id), "Undo gives the chat its row back").toBeVisible({ timeout: ROW_WAIT_MS });
    // Nothing is left in the composer's draft, and none of the two was a word to the session.
    expect(seen.paths("POST").filter((path) => path.endsWith("/messages") || path.endsWith("/done"))).toEqual([]);
  } finally {
    if (standing) await unflagged(page, PROSE);
  }
});

// He begins to answer, and sees that he has to do it at the computer.
test("aChatThatHoldsHisWordsIsFlaggedFromItsMenuAndByItsKeyAndTheWordsStayThere", async ({ fresh }, info) => {
  test.setTimeout(FLAG_TEST_MS);
  const phone = isPhone(info), seen = watch(fresh), WORDS = "the second approach, but first";
  const { page } = await pairIn(fresh, uniqueName("flagwords"));
  await openStream(page, HOLD_S);
  await proseAsItBegan(page);
  const chat = chatRow(page, PROSE), composer = page.getByTestId("composer");
  await expect(chat).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await chat.getAttribute("data-item")) ?? "";
  let standing = false;
  try {
    const undone = async (calls: number, press: () => Promise<void>, back: () => Promise<void>): Promise<void> => {
      await expect(composer).toHaveValue(WORDS);
      await expect(page.getByTestId("chat-flag"), "the bottom has Send, and no Flag").toHaveCount(0);
      await waitedOut(page, SETTLE_MS);
      await press();
      standing = true;
      await expect(page.locator('[data-testid="chat"][data-item="' + id + '"]'), "the chat is left at the press").toHaveCount(0);
      await expect(line(page)).toHaveText("Flagged \u00B7 " + PROSE);
      await expect.poll(() => seen.responses("POST", flagsOf(id)).map((answer) => answer.status), { message: "hera took the flag", timeout: WRITE_WAIT_MS }).toEqual(Array.from({ length: calls }, () => 202));
      const hold = String((seen.responses("POST", flagsOf(id)).at(-1)?.json as { hold_id?: unknown } | undefined)?.hold_id);
      await back();
      await cancelled(seen, hold);
      standing = false;
      await toTheStream(page);
      await waitedOut(page, LIST_SETTLE_MS);
      await openChat(page, PROSE);
    };
    await openChat(page, PROSE);
    await composer.fill(WORDS);
    const entry = page.getByTestId("chat-menu-flag");
    await undone(1, async () => {
      await page.getByTestId("chat-more").click();
      await expect(entry).toHaveText("Flag");
      await expect(entry).toBeInViewport({ ratio: 1 });
      await entry.click();
    }, () => undo(page).click());
    // S once the focus has left the composer, where it is a letter of his; and Z.
    if (!phone) await undone(2, async () => {
      await composer.focus();
      await page.keyboard.press("Escape");
      await expect(composer).not.toBeFocused();
      await page.keyboard.press("s");
    }, () => page.keyboard.press("z"));
    await expect(composer, "his words, as he left them").toHaveValue(WORDS);
    expect(seen.paths("POST").filter((path) => path.endsWith("/messages") || path.endsWith("/done")), "nothing went to the session").toEqual([]);
  } finally {
    if (standing) await unflagged(page, PROSE);
  }
});

// The session's own screen stands beside the Fleet's list, or over it on a phone, and both know of his flag from the press on: hera's snapshot says it
// some seconds after the hold. She hears of the press here only once his hand stands over the toggle, so that the whole hold is before him there,
// however slow the run.
test("theSessionsOwnScreenKnowsTheFlagInsideItsHoldAndUnflagThereTakesItBack", async ({ fresh }, info) => {
  test.setTimeout(FLAG_TEST_MS);
  const phone = isPhone(info), seen = watch(fresh);
  openForm(MENU);
  const { page } = await pairIn(fresh, uniqueName("flaghold"));
  // The Fleet has been read once, so that nothing of it is waited for inside the hold.
  await openFleet(page, HOLD_S);
  await expect(sessionRow(page, MENU)).toBeVisible();
  await page.getByTestId("nav-stream").click();
  const asked = question(page, MENU);
  await expect(asked).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await asked.getAttribute("data-item")) ?? "";
  let hears = (): void => undefined;
  const heard = new Promise<void>((resolve) => {
    hears = resolve;
  });
  await page.route((url) => url.pathname === flagsOf(id), async (route) => {
    await heard;
    await route.continue();
  });
  let standing = false;
  try {
    await flagOnRow(page, asked, phone);
    standing = true;
    await page.getByTestId("nav-fleet").click();
    await expect(markOf(page, MENU)).toBeVisible();
    await openSession(page, MENU);
    await expect(toggle(page)).toBeVisible();
    expect([await toggle(page).textContent(), await page.getByTestId("detail-flagged").count()], "the toggle knows, and since when is hera's to say").toEqual(["Unflag", 0]);
    await waitedOut(page, SETTLE_MS);
    expect(seen.responses("POST", flagsOf(id)), "hera has not heard of it yet").toEqual([]);
    hears();
    await expect.poll(() => seen.responses("POST", flagsOf(id)).map((answer) => answer.status), { message: "hera took the flag", timeout: WRITE_WAIT_MS }).toEqual([202]);
    await toggle(page).click();
    await expect(toggle(page)).toHaveText("Flag");
    const hold = String((seen.responses("POST", flagsOf(id)).at(-1)?.json as { hold_id?: unknown } | undefined)?.hold_id);
    await cancelled(seen, hold);
    await expect(undo(page), "nothing is left to undo").toHaveCount(0);
    // Past the end that the hold would have had, no flag stands, and the row is the one it was.
    await page.waitForTimeout(HOLD_S * 1_000);
    await expect(toggle(page)).toHaveText("Flag");
    standing = false;
    await toTheStream(page);
    await expect(rowOf(page, id)).toBeVisible({ timeout: ROW_WAIT_MS });
    await page.getByTestId("nav-fleet").click();
    await expect(sessionRow(page, MENU)).toBeVisible();
    await expect(page.getByTestId("session-flag")).toHaveCount(0);
  } finally {
    hears();
    if (standing) await unflagged(page, MENU);
  }
});

// He is at the computer, and answers the question where it stands: what the agent then says takes the flag off (J275). dev-approve's record is one that
// hera reads herself, as a real session's; dev-menu's lies where she looks for none, and what that session says there she hears nothing of.
test("answeredAtItsTerminalTheFlagGoesByItselfAndTheSessionsNextQuestionIsARow", async ({ fresh }, info) => {
  test.setTimeout(FLAG_TEST_MS);
  const phone = isPhone(info), seen = watch(fresh);
  endOwnCall();
  ownCall();
  let standing = false;
  const { page } = await pairIn(fresh, uniqueName("flagpane"));
  try {
    await openStream(page, 0);
    const asked = question(page, OWN);
    await expect(asked).toBeVisible({ timeout: ROW_WAIT_MS });
    const id = (await asked.getAttribute("data-item")) ?? "";
    await flagOnRow(page, asked, phone);
    standing = true;
    await expect(rowOf(page, id)).toHaveCount(0);
    await flagTaken(page, seen, id);
    await openFleet(page);
    await expect(markOf(page, OWN)).toBeVisible({ timeout: NEXT_READ_MS });
    expect(paneText(OWN)).toContain(MENU_OPEN);
    paneKeys(OWN, ["Enter"]);
    await expect.poll(() => paneText(OWN), "its pane has left the question").not.toContain(MENU_OPEN);
    await expect(markOf(page, OWN), "the flag goes with no press on the page").toHaveCount(0, { timeout: NEXT_READ_MS });
    standing = false;
    expect(seen.paths("POST").filter((path) => path.startsWith("/v1/sessions/"))).toEqual([]);
    ownCall();
    await toTheStream(page);
    await expect(question(page, OWN), "what the session asks next is a row").toBeVisible({ timeout: ROW_WAIT_MS });
    expect(await question(page, OWN).getAttribute("data-item")).not.toBe(id);
  } finally {
    if (standing) await unflagged(page, OWN);
    endOwnCall();
  }
});

// J275: "a flagged session become unflagged once there is new output from it". It stands at rest as he flags it, and then asks by itself, as a goal, a
// doorbell or a schedule sets it going: he does nothing, here or there, and what it asks is a row.
test("whatAFlaggedSessionAtRestSaysNextTakesTheFlagOffAndItsQuestionIsARow", async ({ fresh }) => {
  test.setTimeout(FLAG_TEST_MS);
  const seen = watch(fresh);
  endOwnCall();
  ownCall();
  let standing = false;
  const { page } = await pairIn(fresh, uniqueName("flagsays"));
  try {
    await openStream(page);
    await expect(question(page, OWN)).toBeVisible({ timeout: ROW_WAIT_MS });
    paneKeys(OWN, ["Enter"]);
    await expect(question(page, OWN), "it is answered, and the session at rest").toHaveCount(0, { timeout: ROW_WAIT_MS });
    await openFleet(page);
    const session = await openSession(page, OWN);
    await toggle(page).click();
    standing = true;
    await expect(page.getByTestId("detail-flagged")).toBeVisible({ timeout: WRITE_WAIT_MS });
    await expect(toggle(page)).toHaveText(L.unflagAction);
    ownCall();
    await expect(toggle(page), "the flag goes by what it says").toHaveText(L.flagAction, { timeout: NEXT_READ_MS });
    standing = false;
    await toTheStream(page);
    await expect(question(page, OWN), "and what it asks is a row").toBeVisible({ timeout: ROW_WAIT_MS });
    expect(seen.bodies("POST", "/v1/sessions/" + session + "/flag"), "his one press").toEqual([{ flagged: true, write_id: expect.stringMatching(WRITE_ID) }]);
  } finally {
    if (standing) await unflagged(page, OWN);
    endOwnCall();
  }
});

// John's J274 of 2026-12-24: "no buttons pressed in the UI should send anything unless I specifically ask to chat with the [session]". The question
// that waits offers no answer on the session's own screen nor over its chat; what he writes in the chat goes, and takes the flag off.
test("noButtonAnswersAFlaggedSessionAndHisMessageInItsChatTakesTheFlagOff", async ({ fresh }, info) => {
  test.setTimeout(FLAG_TEST_MS);
  const phone = isPhone(info), seen = watch(fresh), WORDS = "The first bench for " + info.project.name + ".";
  const { page } = await pairIn(fresh, uniqueName("flagback"));
  await openStream(page, 0);
  await proseAsItBegan(page);
  const poll = declaredPoll("Which bench stays for " + info.project.name + "?"), chat = chatRow(page, PROSE);
  for (const one of [rowOf(page, poll), chat]) await expect(one).toBeVisible({ timeout: ROW_WAIT_MS });
  const chatId = (await chat.getAttribute("data-item")) ?? "";
  let standing = false;
  try {
    await flagOnRow(page, rowOf(page, poll), phone);
    standing = true;
    await expect(rowOf(page, poll)).toHaveCount(0);
    await flagTaken(page, seen, poll);
    await openFleet(page);
    await expect(markOf(page, PROSE)).toBeVisible({ timeout: NEXT_READ_MS });
    await openSession(page, PROSE);
    // What the bar of the question `on` the screen says and offers: the flag's line, and nothing that answers.
    const dead = async (on: Locator): Promise<void> => {
      await expect(on.getByTestId("bar-reason")).toHaveText(L.flaggedNoAnswer, { timeout: LIVE_WAIT_MS });
      await expect(on.locator('[data-testid="option"], [data-testid^="escape-"]')).toHaveCount(0);
    };
    await dead(page.locator('[data-testid="detail-panel"][data-item="' + poll + '"]'));
    await waitedOut(page, SETTLE_MS);
    await page.getByTestId("detail-chat").click();
    const screen = page.locator('[data-testid="chat"][data-item="' + chatId + '"]'), composer = page.getByTestId("composer");
    await expect(screen).toBeVisible({ timeout: WRITE_WAIT_MS });
    await dead(pinnedOf(page, poll));
    // Nothing has been sent it so far, and the flag stands though its chat is open.
    const sent = (): string[] => seen.paths("POST").filter((path) => /\/(?:answer|reply|chat|messages|resend)$/.test(path));
    expect(sent()).toEqual([]);
    await expect(composer).toBeVisible();
    await waitedOut(page, SETTLE_MS);
    await say(page, WORDS);
    await expect.poll(() => answered(seen), { message: "hera took his message", timeout: WRITE_WAIT_MS }).toEqual([202]);
    await openFleet(page);
    await openSession(page, PROSE);
    await expect(toggle(page), "the flag goes with no press of its toggle").toHaveText(L.flagAction, { timeout: NEXT_READ_MS });
    await expect(page.getByTestId("detail-flagged")).toHaveCount(0);
    standing = false;
    expect(seen.paths("POST").filter((path) => path.startsWith("/v1/sessions/") && path.endsWith("/flag"))).toEqual([]);
    // What the session says to it is a row, its chat. (His words closed the question it had declared, as they do with no flag.)
    await toTheStream(page);
    await expect(rowOf(page, chatId)).toBeVisible({ timeout: ROW_WAIT_MS });
  } finally {
    if (standing) await unflagged(page, PROSE);
  }
});

// He has the question open in a second window as he flags its session from the list of the first: the answers he sees there go dead where they stand, and
// the flag's line says why. And a page that has not heard of the flag has them live: hera refuses its press, the pane is typed nothing, and the flag stands.
test("aSecondWindowsAnswersGoDeadAsTheFlagIsSetAndAPageThatHasNotHeardOfItIsRefused", async ({ fresh, guard }, info) => {
  test.setTimeout(FLAG_TEST_MS);
  const phone = isPhone(info), seen = watch(fresh);
  openForm(MENU);
  const { page } = await pairIn(fresh, uniqueName("flagtwo"));
  await openStream(page, 0);
  const asked = question(page, MENU);
  await expect(asked).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await asked.getAttribute("data-item")) ?? "";
  const second = await fresh.newPage(), unheard = await fresh.newPage();
  await withoutTheFlag(unheard);
  let standing = false;
  try {
    for (const one of [second, unheard]) {
      await openStream(one);
      expect(await openItem(one, MENU)).toBe(id);
      await expect(one.getByTestId("option").first()).toBeEnabled({ timeout: LIVE_WAIT_MS });
    }
    await page.bringToFront();
    await flagOnRow(page, asked, phone);
    standing = true;
    await flagTaken(page, seen, id);
    await expect(second.getByTestId("item-was").getByTestId("bar-reason")).toHaveText(L.flaggedNoAnswer, { timeout: ROW_WAIT_MS });
    await second.bringToFront();
    await waitedOut(second, SETTLE_MS);
    // A press where the first answer stands, and its key.
    const at = await middleOf(second.getByTestId("option").first());
    await (phone ? second.touchscreen.tap(at.x, at.y) : second.mouse.click(at.x, at.y));
    if (!phone) await second.keyboard.press("1");
    await second.waitForTimeout(1_000);
    expect(seen.paths("POST").filter((path) => path.endsWith("/answer")), "nothing was sent from it").toEqual([]);

    await unheard.bringToFront();
    await waitedOut(unheard, SETTLE_MS);
    await unheard.getByTestId("option").first().click();
    await expect.poll(() => seen.responses("POST", "/v1/items/" + id + "/answer"), { message: "hera refuses it", timeout: WRITE_WAIT_MS })
      .toMatchObject([{ status: 422, json: { error: { code: "needs_pane" } } }]);
    expect(paneText(MENU), "its menu stands as it stood").toContain(MENU_OPEN);
    await page.bringToFront();
    await openFleet(page);
    await expect(markOf(page, MENU), "and the flag with it").toBeVisible({ timeout: NEXT_READ_MS });
    expect(takeLines(guard, UNPROCESSABLE_LINE), "the browser's line for her refusal").toBe(1);
  } finally {
    for (const one of [second, unheard]) await one.close();
    if (standing) await unflagged(page, MENU);
  }
});

// Every page of `context`, or the one page it is, from now on hears a gateway that has no flag: the word that says she has it is taken out of her health, in the answers to the
// page's syncs and in the frames of its stream, which are read by the page's own `fetch`, wrapped before the client takes it.
async function withoutTheFlag(context: Pick<BrowserContext, "route"> & { addInitScript: Page["addInitScript"] }): Promise<void> {
  await context.route("**/v1/sync*", async (route) => {
    const response = await route.fetch();
    return route.fulfill({ response, body: (await response.text()).replace(/"session_flags": ?true, ?/g, "") });
  });
  await context.addInitScript(() => {
    const real = window.fetch.bind(window);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const response = await real(input, init);
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (new URL(url, location.href).pathname !== "/v1/stream" || response.body === null || !response.ok) return response;
      const decoder = new TextDecoder(), encoder = new TextEncoder(), without = (text: string): string => text.replace(/"session_flags": ?true, ?/g, "");
      let rest = "";
      const lines = new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, out) {
          const all = (rest + decoder.decode(chunk, { stream: true })).split("\n");
          rest = all.pop() ?? "";
          if (all.length > 0) out.enqueue(encoder.encode(without(all.join("\n") + "\n")));
        },
        flush(out) {
          if (rest !== "") out.enqueue(encoder.encode(without(rest)));
        },
      });
      return new Response(response.body.pipeThrough(lines), { status: response.status, statusText: response.statusText, headers: response.headers });
    };
  });
}

test("underAGatewayWithoutTheFlagItIsOfferedNowhereAndSDoesNothing", async ({ fresh }, info) => {
  test.setTimeout(FLAG_TEST_MS);
  const phone = isPhone(info), seen = watch(fresh);
  openForm(MENU);
  await withoutTheFlag(fresh);
  const { page } = await pairIn(fresh, uniqueName("flagless"));
  await openStream(page, 0);
  const row = question(page, MENU), menu = page.getByTestId("row-menu"), any = page.locator('[data-action="flag"], [data-testid="item-flag"], [data-testid="menu-flag"], [data-testid="chat-flag"], [data-testid="detail-flag"]');
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  await waitedOut(page, LIST_SETTLE_MS);
  // The row, its end and its menu; each is there, and none has Flag.
  expect((await actionsOf(row)).at(-1), "the row's last act").toBe("chat");
  if (phone) await row.dispatchEvent("contextmenu");
  else {
    await row.hover();
    await row.getByTestId("row-more").click();
  }
  await expect(menu).toBeVisible();
  await expect(any).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  // The item's screen and its More.
  const id = await openItem(page, MENU);
  await waitedOut(page, SETTLE_MS);
  await page.getByTestId("item-menu").click();
  await expect(page.getByTestId("menu-copy")).toBeVisible();
  await expect(any).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("menu-copy")).toHaveCount(0);
  if (!phone) {
    await page.keyboard.press("s");
    await page.waitForTimeout(1_000);
    await expect(page.getByTestId("item")).toHaveAttribute("data-item", id);
  }
  // The session's own screen.
  await openFleet(page);
  await openSession(page, MENU);
  await expect(page.getByTestId("session-detail").getByTestId("option").first()).toBeVisible({ timeout: ACT_WAIT_MS });
  await expect(any).toHaveCount(0);
  await expect(page.getByTestId("session-flag")).toHaveCount(0);
  expect(seen.paths("POST").filter((path) => path.endsWith("/flag"))).toEqual([]);
});

// In the page: where each part of every session's row of the Fleet's list stands, by the row's session and the part's name. A title's place is where it begins
// and how tall it is: its width is what gives way to the mark, where the line is full.
function placesInPage(): Record<string, number[]> {
  const places: Record<string, number[]> = {};
  for (const row of document.querySelectorAll('[data-testid="session-row"]')) {
    const session = row.getAttribute("data-session") ?? "", own = row.getBoundingClientRect();
    places[session + " row"] = [own.left, own.top, own.width, own.height];
    // An age is left out: its words are the clock's and change by themselves.
    for (const part of ["session-word", "row-open", "session-host", "session-mark", "session-reason", "session-goal"]) {
      const at = row.querySelector('[data-testid="' + part + '"]')?.getBoundingClientRect();
      if (at !== undefined) places[session + " " + part] = [at.left, at.top, at.width, at.height];
    }
    const title = row.querySelector('[data-testid="session-title"]')?.getBoundingClientRect();
    if (title !== undefined) places[session + " title"] = [title.left, title.top, 0, title.height];
  }
  return places;
}

// What of `before` stands elsewhere in `after`, or is gone, each said by its name.
function moved(before: Record<string, number[]>, after: Record<string, number[]>): string[] {
  return Object.entries(before).flatMap(([name, was]) => {
    const now = after[name];
    if (now === undefined) return [name + ": gone"];
    return was.every((value, at) => Math.abs(value - (now[at] ?? Number.NaN)) <= SAME_PX) ? [] : [name + ": " + JSON.stringify(was) + " -> " + JSON.stringify(now)];
  });
}

test("theMarkMovesNothingAsItComesAndGoesInTheFleetAndInTheSummary", async ({ fresh }, info) => {
  test.setTimeout(FLAG_TEST_MS);
  const phone = isPhone(info), AT = new Date(Date.now() - 3_600_000).toISOString();
  // A session at rest whose goal is blocked, one paused under a title that fills its line on a phone, and one at work.
  const LONG = "a-session-with-a-title-longer-than-a-phone-is-wide", STANDS = { "dev-idle": { tool: "pi", status: "idle", goal: "blocked" },
    "dev-doorbell": { tool: "pi", status: "idle", goal: "paused", title: LONG }, "dev-running": {} } as const;
  // The Inbox lists nothing in this case, so that the summary stands under it.
  await ownList(fresh, "nothing of the fleet's", []);
  const { page } = await pairIn(fresh, uniqueName("flagmark"));
  const standing = await standIn(page, new Map(Object.entries(STANDS)), true);
  const flag = (on: boolean): void => {
    for (const [title, stood] of Object.entries(STANDS)) standing.of.set(title, { ...stood, flagged: on ? AT : null });
  };
  const shownAs = ["dev-idle", LONG, "dev-running"];

  // The Fleet's list, a pointer at rest on the row whose mark comes and goes.
  await openFleet(page);
  await expect(sessionRow(page, LONG)).toBeVisible({ timeout: NEXT_READ_MS });
  await sessionRow(page, LONG).scrollIntoViewIfNeeded();
  const under = await middleOf(sessionRow(page, LONG).getByTestId("row-open"));
  if (!phone) await page.mouse.move(under.x, under.y);
  const plain = await page.evaluate(placesInPage);
  flag(true);
  for (const title of shownAs) await expect(markOf(page, title), title).toBeVisible({ timeout: NEXT_READ_MS });
  await expect(page.getByTestId("session-flag")).toHaveCount(shownAs.length);
  expect(moved(plain, await page.evaluate(placesInPage)), "what stands elsewhere in the Fleet with the marks").toEqual([]);
  // Last on the name's line, whole and inside the window, also after a title that is cut.
  for (const title of shownAs) {
    const laid = await sessionRow(page, title).evaluate((row) => {
      const at = (id: string): DOMRect => row.querySelector('[data-testid="' + id + '"]')!.getBoundingClientRect(), mark = at("session-flag"), name = at("session-title");
      const line = row.querySelector('[data-testid="session-flag"]')!.parentElement!;
      return { last: line.lastElementChild === row.querySelector('[data-testid="session-flag"]'), after: mark.left >= name.right, oneLine: mark.top < name.bottom && mark.bottom > name.top,
        inside: mark.right <= row.getBoundingClientRect().right && mark.right <= document.documentElement.clientWidth, pageOver: document.documentElement.scrollWidth - document.documentElement.clientWidth };
    });
    expect(laid, title).toEqual({ last: true, after: true, oneLine: true, inside: true, pageOver: 0 });
  }
  flag(false);
  await expect(page.getByTestId("session-flag")).toHaveCount(0, { timeout: NEXT_READ_MS });
  expect(moved(plain, await page.evaluate(placesInPage)), "what stands elsewhere in the Fleet once they have gone").toEqual([]);

  // The summary's lines: every part of every line to a hundredth of a pixel; but a flagged line has no Resume and no Why (J276), whose room its title and its word have.
  await toTheStream(page);
  await expect(glanceOf(page)).toBeVisible({ timeout: LIVE_WAIT_MS });
  await expect(lineOf(page, LONG)).toBeVisible({ timeout: NEXT_READ_MS });
  const lines = await boxes(page), marks = page.getByTestId("fleet-glance-flag");
  expect(Object.keys(lines[LONG] ?? {}), "the full line has its two links").toEqual(expect.arrayContaining(["resume", "why", "host"]));
  flag(true);
  await expect(marks).toHaveCount(shownAs.length, { timeout: NEXT_READ_MS });
  const kept = (all: typeof lines): unknown => Object.fromEntries(Object.entries(all).map(([title, parts]) =>
    [title, shownAs.includes(title) ? Object.fromEntries(Object.entries(parts).filter(([part]) => !["resume", "why", "title", "word"].includes(part))) : parts]));
  const flagged = await boxes(page);
  expect(kept(flagged), "the summary with the marks").toEqual(kept(lines));
  for (const title of shownAs) expect(Object.keys(flagged[title] ?? {}), title + ": no link").not.toEqual(expect.arrayContaining([expect.stringMatching(/^(?:resume|why)$/)]));
  for (const title of shownAs) {
    const mark = lineOf(page, title).getByTestId("fleet-glance-flag");
    await expect(mark).toHaveAttribute("aria-label", "Flagged");
    const own = await box(mark), [left = 0, top = 0, width = 0, height = 0] = lines[title]?.["host"] ?? [], wide = await page.evaluate(() => document.documentElement.clientWidth);
    expect([own.x >= left + width, own.y < top + height && own.y + own.height > top, own.x + own.width <= wide], title + ": after the host, on its line, inside the window").toEqual([true, true, true]);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "the page is no wider for them").toBe(0);
  flag(false);
  await expect(marks).toHaveCount(0, { timeout: NEXT_READ_MS });
  expect(await boxes(page), "the summary once they have gone").toEqual(lines);
});
