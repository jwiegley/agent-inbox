// The mark of a chat whose session stands in a question comes and goes
// while the chat is listed and while it is open (CC-170), in a browser,
// against the fixture fleet's own session for it, dev-ask (support/ask.ts).
//
// While hera's reader reads a call pending in a session, that session's
// chat of the direct route carries the mark `A question is open in the
// session: answer it first`, and hera refuses a message and a Send again to
// it; when the call is over the mark comes off. `dev-fleet pi-ask` puts the
// mark on, within a round of the reader, and a Reply to the question takes
// it off. The page draws a marked chat as one that takes no text, under the
// mark's line. What these cases hold beside:
//
// - what he typed in the composer is kept through the mark's coming and
//   going, neither cleared nor sent;
// - a message's Send again is not offered while the mark stands, and is
//   again once it is off;
// - the chat's row in the list is the same row, in its place and with its
//   words, through both turns;
// - a Send that reaches hera before the page has heard of the mark is
//   refused in the mark's own words, his text kept; once the mark has come
//   the bottom says them and the refusal's line is gone, so that they stand
//   once; and no line is said when the mark is off.
//
// Every case opens the chat from the menu of the session's question, which
// offers it again (the chat itself says that a question is open), answers
// that question from the panel pinned in the chat, and so begins on a chat
// that takes text. Nothing rides on a stand-in; the last case keeps hera's
// stream from the page for a round (support/still.ts), which changes no
// word of hers.
import type { BrowserContext, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { ASK, askedDevice, askRows, endAsk } from "./support/ask";
import { readEnv } from "./support/env";
import { fleet } from "./support/fleet";
import { LIST_SETTLE_MS, ROW_START, ROW_WAIT_MS, rowOf, SETTLE_MS, waitedOut, WRITE_WAIT_MS } from "./support/page";
import type { Watched as Calls } from "./support/page";
import { holdTheStream, letTheStreamGo, streamsCanBeHeld, watchRows } from "./support/still";

// hera's line for the mark (the gateway's `vocab.CHAT_UNDER_QUESTION`), and the line of her refusal of a write to a chat so marked, `chat_under_question`:
// the mark's own words with a period.
const QUESTION = "A question is open in the session: answer it first", REFUSED = QUESTION + ".";
// What he types into the composer, and his answer to the session's question.
const DRAFT = "Keep the index as it is, and say why.", SAID = "The archive.";
// How long a case may take; how long hera's reader may take to see a call come or go, a round, a tick and a hold; and how long a list is read after
// what was awaited has come.
const MARK_TEST_MS = 300_000, TURN_MS = 60_000, AFTER_MS = 3_000;

// The session's question is answered from the panel pinned in its chat, by the Reply's sheet: hera types the answer, and the mark comes off.
async function answerFromThePin(page: Page): Promise<void> {
  const chat = page.getByTestId("chat");
  await expect(chat.getByTestId("escape-reply")).toBeVisible({ timeout: TURN_MS });
  await waitedOut(page, SETTLE_MS);
  await chat.getByTestId("escape-reply").click();
  await page.getByTestId("sheet-text").fill(SAID);
  await page.getByTestId("sheet-send").click();
  await expect(chat.getByTestId("composer"), "the composer, the mark off").toBeVisible({ timeout: TURN_MS });
  await expect(chat.getByTestId("chat-reason")).toHaveCount(0);
}

// A device of the case's own with dev-ask's chat open and taking text: the session asked, its chat was opened from the question's menu, where it
// said that a question is open and offered no composer, and the question was answered from the pinned panel. The chat's id with it.
async function openedChat(fresh: BrowserContext): Promise<{ page: Page; seen: Calls; chatId: string }> {
  await streamsCanBeHeld(fresh);
  const { page, seen, id } = await askedDevice(fresh);
  await waitedOut(page, LIST_SETTLE_MS);
  await rowOf(page, id).getByTestId("row-open").click({ position: ROW_START });
  const item = page.locator('[data-testid="item"][data-item="' + id + '"]');
  await expect(item).toBeVisible({ timeout: ROW_WAIT_MS });
  await waitedOut(page, SETTLE_MS);
  await item.getByTestId("item-menu").click();
  await page.getByTestId("menu-chat").click();
  const chat = page.getByTestId("chat");
  await expect(chat.getByTestId("chat-title")).toHaveText(ASK, { timeout: ROW_WAIT_MS });
  // Marked: the mark's line under no head, and no composer.
  await expect(chat.getByTestId("chat-reason")).toHaveText(QUESTION, { timeout: TURN_MS });
  await expect(chat.getByTestId("composer")).toHaveCount(0);
  await expect(chat.locator(".quote .label")).toHaveCount(0);
  await answerFromThePin(page);
  const opened = seen.responses("POST", "/chats").map((answer) => (answer.json as { chat_id?: string } | null)?.chat_id ?? "");
  expect(opened.length, "the chats opened").toBe(1);
  return { page, seen, chatId: opened[0] ?? "" };
}

// Whether a change that a watch of the rows noted is only a row's age read anew, `now` become `1m`: the clock's own tick in the row's words.
function onlyARowsAge(change: string): boolean {
  const sides = /: its words \[(.*)\] -> \[(.*)\]$/s.exec(change);
  const ageless = (side: string): string => side.replace(/(?:now|\d+[mhd])/g, "");
  return sides !== null && !change.includes("its top ") && !change.includes("its height ") && !change.includes("its controls ") && ageless(sides[1] ?? "") === ageless(sides[2] ?? "");
}

// On a phone, from the chat back to the list: the chat's way back, and the way back of the question's screen that it was opened over.
async function toTheList(page: Page): Promise<void> {
  const list = page.locator('[data-testid="stream"] [data-testid="row"]').first();
  for (let step = 0; step < 4 && !(await list.isVisible()); step += 1) {
    const back = page.locator('[data-testid="chat-back"], [data-testid="item-back"]').last();
    await back.click();
    await page.waitForTimeout(400);
  }
  await expect(list, "the list").toBeVisible();
}

// The messages the device asked hera to take, by her answers' statuses.
function messages(seen: Calls): number[] {
  return seen.responses("POST", "/messages").map((answer) => answer.status);
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

// The session is taken away after each case, whatever the case came to.
test.afterEach(() => {
  if (readEnv().fleet) endAsk();
});

// His words in the composer, and the session asks again: the mark comes, the
// composer gives way to the mark's line, and nothing is sent. The question
// answered, the mark goes: the composer is back with his words as he left
// them, and no message was asked of hera.
test("aDraftInTheComposerIsKeptThroughTheMarksComingAndGoingAndIsNotSent", async ({ fresh }) => {
  test.setTimeout(MARK_TEST_MS);
  const { page, seen } = await openedChat(fresh);
  const chat = page.getByTestId("chat"), composer = chat.getByTestId("composer");
  await composer.fill(DRAFT);
  expect(fleet(["pi-ask"]).status, "dev-fleet pi-ask, again").toBe(0);
  await expect(chat.getByTestId("chat-reason")).toHaveText(QUESTION, { timeout: TURN_MS });
  await expect(composer).toHaveCount(0);
  await answerFromThePin(page);
  await expect(composer).toHaveValue(DRAFT);
  expect(messages(seen), "the messages asked of hera").toEqual([]);
});

// A message that hera held and did not send, the session having asked
// meanwhile: it says so. While the mark stands it offers no Send again,
// which hera would refuse; the mark off, it offers it, and his press is
// taken.
test("aMessagesSendAgainIsNotOfferedWhileTheMarkStandsAndIsAgainOnceItIsOff", async ({ fresh }) => {
  test.setTimeout(MARK_TEST_MS);
  const { page, seen } = await openedChat(fresh);
  const chat = page.getByTestId("chat"), composer = chat.getByTestId("composer");
  await composer.fill(DRAFT);
  await waitedOut(page, SETTLE_MS);
  await chat.getByTestId("send").click();
  await expect.poll(() => messages(seen), "hera's answer to the message").toEqual([202]);
  // The session asks while hera holds the message: she sends nothing into its question.
  expect(fleet(["pi-ask"]).status, "dev-fleet pi-ask, again").toBe(0);
  const mine = chat.locator('[data-testid="message"][data-from="john"]').filter({ hasText: DRAFT });
  await expect(mine.getByTestId("delivery-line")).toHaveText(/^Not sent: /, { timeout: TURN_MS });
  await expect(chat.getByTestId("chat-reason")).toHaveText(QUESTION, { timeout: TURN_MS });
  await page.waitForTimeout(AFTER_MS);
  await expect(mine.getByTestId("delivery-line")).toHaveText(/^Not sent: /);
  await expect(chat.getByTestId("send-again")).toHaveCount(0);
  // The mark off: Send again is offered, and taken.
  await answerFromThePin(page);
  const again = mine.getByTestId("send-again");
  await expect(again).toBeVisible();
  await expect(again).toBeEnabled({ timeout: WRITE_WAIT_MS });
  await again.click();
  await expect.poll(() => seen.responses("POST", "/resend").map((answer) => answer.status), "hera's answer to the Send again").toEqual([202]);
});

// The chat's row in the list. A message of his lists the chat; the session
// asks, and its question's row comes at the list's end; the chat is marked.
// Its row is the same row, of the same item, where it stood and with the
// words it had, and no row that stood has moved. Opened, the chat says the
// mark. The question answered and the mark off, the row is the same still.
test("aListedChatsRowIsTheSameRowInItsPlaceThroughTheMarksComingAndGoing", async ({ fresh }, info) => {
  test.setTimeout(MARK_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const { page, seen, chatId } = await openedChat(fresh);
  const chat = page.getByTestId("chat");
  await chat.getByTestId("composer").fill(DRAFT);
  await waitedOut(page, SETTLE_MS);
  await chat.getByTestId("send").click();
  await expect.poll(() => messages(seen), "hera's answer to the message").toEqual([202]);
  if (phone) await toTheList(page);
  const row = rowOf(page, chatId);
  await expect(row, "the chat's row").toBeVisible({ timeout: TURN_MS });
  await expect(row).toHaveAttribute("data-kind", "chat");
  // Past the message's hold and hera's word of it, so that the row reads what it will read.
  await page.waitForTimeout(12_000);
  await waitedOut(page, LIST_SETTLE_MS);
  const before = await askRows(page);
  let endRows = await watchRows(page);

  // The session asks: its question's row comes, and the chat is marked.
  expect(fleet(["pi-ask"]).status, "dev-fleet pi-ask, again").toBe(0);
  let asked = "";
  await expect.poll(async () => {
    asked = (await askRows(page)).find((one) => !before.includes(one)) ?? "";
    return asked;
  }, { message: "the row of the question asked", timeout: TURN_MS }).not.toBe("");
  await page.waitForTimeout(AFTER_MS + 12_000);
  let rows = await endRows();
  expect(rows.frames, "the frames read").toBeGreaterThan(10);
  expect([rows.moved, rows.changed.filter((one) => one.includes(chatId) && !onlyARowsAge(one)), rows.came, rows.last.includes(chatId), Object.keys(rows.stale)],
    "what moved of the rows that stood, what changed of the chat's row but its age, what came, whether the chat's row stands, and the rows of what was").toEqual([[], [], [asked], true, []]);
  await expect(row.locator('[data-testid="row-mark"]')).toHaveCount(0);
  // Opened, the chat says the mark: it was marked while its row stood.
  await waitedOut(page, LIST_SETTLE_MS);
  await row.getByTestId("row-open").click({ position: ROW_START });
  await expect(chat.getByTestId("chat-reason")).toHaveText(QUESTION, { timeout: TURN_MS });
  await answerFromThePin(page);
  if (phone) await toTheList(page);
  await expect(row).toBeVisible();
  await waitedOut(page, LIST_SETTLE_MS);
  endRows = await watchRows(page);
  await page.waitForTimeout(AFTER_MS);
  rows = await endRows();
  expect([rows.moved, rows.changed.filter((one) => one.includes(chatId) && !onlyARowsAge(one)), rows.last.includes(chatId), Object.keys(rows.stale)], "the same, the mark off")
    .toEqual([[], [], true, []]);
});

// A Send that races the mark. hera's stream is kept from the page while the
// session asks and her reader looks: she holds the chat marked, and the page
// still draws its composer. His Send is refused by her at the call
// (`chat_under_question`), and he reads the mark's own words at once, under
// the composer, his words kept in it. The stream let go, the mark comes: the
// bottom says the mark's line, and the refusal's is said no more, so that
// the words stand once. The question answered, the composer is back with
// his words and no line under it; the one message asked of hera was the one
// she refused.
test("aSendThatRacesTheMarkIsRefusedInTheMarksOwnWordsWhichStandOnceWhenTheMarkComesAndHisWordsAreKept", async ({ fresh, guard }) => {
  test.setTimeout(MARK_TEST_MS);
  const { page, seen } = await openedChat(fresh);
  const chat = page.getByTestId("chat"), composer = chat.getByTestId("composer"), line = chat.getByTestId("chat-line");
  await composer.fill(DRAFT);
  await holdTheStream(page);
  expect(fleet(["pi-ask"]).status, "dev-fleet pi-ask, again").toBe(0);
  // A round of hera's reader and a tick of her engine: she has marked the chat, and the page has not heard.
  await page.waitForTimeout(16_000);
  await expect(composer).toBeVisible();
  await chat.getByTestId("send").click();
  await expect.poll(() => messages(seen), "hera's answer to the message").toEqual([422]);
  expect(seen.responses("POST", "/messages").map((answer) => (answer.json as { error?: { code?: string } } | null)?.error?.code), "hera's refusal").toEqual(["chat_under_question"]);
  await expect(line).toHaveText(REFUSED);
  await expect(composer).toHaveValue(DRAFT);
  // The page hears: the mark's own line, once. The refusal's is said no more.
  await letTheStreamGo(page);
  await expect(chat.getByTestId("chat-reason")).toHaveText(QUESTION, { timeout: TURN_MS });
  await expect(line).toHaveText("");
  await expect(chat.getByText(QUESTION)).toHaveCount(1);
  await expect(composer).toHaveCount(0);
  await answerFromThePin(page);
  await expect(composer).toHaveValue(DRAFT);
  await expect(line).toHaveText("");
  expect(messages(seen), "the messages asked of hera").toEqual([422]);
  // The browser's own line for hera's 422 is the test's doing.
  expect(guard.console.filter((written) => /status of 422/.test(written)).length).toBeLessThanOrEqual(1);
  guard.console.splice(0, guard.console.length, ...guard.console.filter((written) => !/status of 422/.test(written)));
});
