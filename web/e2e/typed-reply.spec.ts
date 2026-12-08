// A session's question that only John's words answer takes them in the
// Inbox (J189 and CC-166; John's word of 2026-12-08, of the row of such a
// question once it was served: "it's visible in the Inbox but I can't
// actually answer."), in a browser, against the fixture fleet.
//
// hera types his answer into such a question herself, and serves it with no
// option, no mark for its terminal and its Reply enabled via `native-text`.
// Its row says that it takes his words, `type an answer`, and offers the
// act, Reply, first at its end; Reply and R open the item with the field of
// his answer ready. The item's screen has that field where the options
// would stand, with its Send and one line over it; it keeps what he typed
// across a step away and back, says its count near hera's limit of 500
// characters, and says why a text cannot be sent or a Send was refused.
//
// The last case is the whole way, on the fleet's own session for it, dev-ask
// (`dev-fleet pi-ask`, a Pi session stopped in such a question): the item is
// hera's as she shapes it, his answer goes by the field, and hera types it
// into the session's form and says `Recorded`.
//
// The three before it stand on dev-menu's open question, given that shape
// on its way to the page (support/typedRow.ts, the shape `words`), as the
// cases of typed-row.spec.ts stand on the other: they were written before
// the fleet had dev-ask, and they ask what hera gives on no demand. hera
// holds another item under dev-menu's id, one with options, so what she is
// asked by the field's Send there is answered by the test, in her words: a
// call that is cut, her refusal of a text, and her hold of it. Every other
// call is hera's own to answer, and nothing else is written to the item.
// The question hera cannot type into keeps the form typed-row.spec.ts holds.
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { ownDevice } from "./support/chat";
import { fleet, openForm } from "./support/fleet";
import { answersOf, HOLD_S, itemWrites, LIST_SETTLE_MS, question, ROW_START, ROW_WAIT_MS, rowButton, rowOf, SETTLE_MS, takeCutLines, waitedOut, WRITE_WAIT_MS } from "./support/page";
import type { Watched as Calls } from "./support/page";
import { readEnv } from "./support/env";
import { typedAnswers } from "./support/typedRow";

// The session whose question stands in, and hera's line for the Chat of a question that takes a typed answer (the gateway's `vocab.TYPED_ANSWER`).
const MENU = "dev-menu", TYPED = "A typed answer: answer at the terminal";
// The row's mark, the line over the field, and the device's lines for a text that cannot be sent (src/core/lines.ts).
const MARK = "type an answer", WAITS = "The session waits for your typed answer.";
const TOO_LONG = "Too long: at most 500 characters.", ONE_LINE = "One line only: no line break or tab.";
// What he types, and hera's refusal of a text for what it holds, as her sanitizer words it.
const SAID = "Use the staging lock, and keep the index.";
const SECRET = "Not sent: the answer looks like it holds a secret; type it at the terminal";
// The page's line for a call that got no answer, under the field and on the strip: his Send sends it again.
const NOT_SENT = "Not sent \u00B7 Send";
// How long a case may take: the fleet's passes and the page's waits.
const TYPED_TEST_MS = 300_000;
// The fleet's own session that asks a question with no options, and how long hera may take to type his answer into its form once the hold has ended.
const ASK = "dev-ask", TYPED_IN_MS = 30_000;

// A device of the case's own on which dev-menu's open question is one that only his words answer, at the list, under a hold of HOLD_S.
async function wordsDevice(fresh: Parameters<typeof ownDevice>[0]): Promise<{ page: Page; seen: Calls }> {
  await typedAnswers(fresh, MENU, TYPED, "words");
  return ownDevice(fresh, HOLD_S);
}

// Every control of `root`: what it is, what it says it does, and whether it is disabled or says so.
function controlsOf(root: Locator): Promise<[string | null, string | null, boolean][]> {
  return root.locator("button, a, input, textarea, select").evaluateAll((all) => all.map((one): [string | null, string | null, boolean] =>
    [one.getAttribute("data-testid"), one.getAttribute("data-action"), (one as HTMLButtonElement).disabled === true || one.getAttribute("aria-disabled") === "true"]));
}

// The row's mark that its item takes his words, among whatever other marks the row bears.
function markOf(row: Locator): Locator {
  return row.getByTestId("row-mark").filter({ hasText: new RegExp("^" + MARK + "$") });
}

// The row's Reply, pressed: its own button at the row's end under a mouse, and its menu's entry on a phone.
async function pressReply(page: Page, row: Locator, phone: boolean): Promise<void> {
  if (phone) {
    await row.dispatchEvent("contextmenu");
    await page.getByTestId("row-menu").locator('[data-testid="menu-item"][data-action="reply"]').click();
  } else {
    await row.hover();
    await rowButton(row, "reply").click();
  }
}

// From the item's screen back to the list: the field left first, where it holds the focus, then the screen's own way back.
async function backToTheList(page: Page, phone: boolean): Promise<void> {
  await page.getByTestId("item").getByTestId("item-back").click();
  if (phone) await expect(page.getByTestId("item")).toHaveCount(0);
}

// The box of `part` in the window, to a tenth of a pixel.
async function boxOf(part: Locator): Promise<number[]> {
  const box = await part.boundingBox();
  if (box === null) throw new Error("no box");
  return [box.x, box.y, box.width, box.height].map((one) => Math.round(one * 10) / 10);
}

// In the page, from now on: at each animation frame in which the field's Send is drawn, how long since the watch began and whether it then waits its settle time.
function watchSend(name: string): void {
  const frames: [number, boolean, boolean][] = [];
  Reflect.set(window, name, frames);
  const since = performance.now();
  const read = (): void => {
    if (Reflect.get(window, name) !== frames) return;
    const send = document.querySelector('[data-testid="item"] [data-testid="bar-send"]');
    if (send instanceof HTMLButtonElement) frames.push([Math.round(performance.now() - since), send.getAttribute("data-settling") === "true", send.disabled]);
    requestAnimationFrame(read);
  };
  requestAnimationFrame(read);
}
const SEND_FRAMES = "__typedSend";

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

// The row, as the list is opened: among the questions with its one mark,
// `type an answer`, and no mark for its terminal; no option's button and no
// option listed. At its end Reply stands first, then Open and Mark read,
// which stay, and its menu has Reply first; none is disabled once the list
// has settled (J123). Reply opens the item's screen with the field holding
// the focus, so that what he types next is his answer and no key of the
// page's. Escape leaves the field, the text kept. R on the selected row is
// the row's Reply; the field then holds what he typed before he stepped
// away, and its Send, live now, waits the settle time after his act as
// every control does (J139). The row's own control and a digit open the
// item as they open any, and give the field no focus. Nothing is written.
test("theRowOfAQuestionThatOnlyHisWordsAnswerSaysSoAndItsReplyOpensTheItemWithTheFieldReady", async ({ fresh }, info) => {
  test.setTimeout(TYPED_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  openForm(MENU);
  const { page, seen } = await wordsDevice(fresh);
  const row = question(page, MENU);
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await row.getAttribute("data-item")) ?? "";
  await expect(row).toHaveAttribute("data-kind", "poll");
  await expect(markOf(row)).toHaveCount(1);
  await expect(row.getByTestId("row-mark").filter({ hasText: "answer at the terminal" })).toHaveCount(0);
  await expect(row.locator('[data-testid="row-options"], [data-testid="row-listed"]')).toHaveCount(0);
  await expect(answersOf(row)).toHaveCount(0);

  // What the row offers, the list settled: Reply first, and nothing of it disabled.
  await waitedOut(page, LIST_SETTLE_MS);
  await expect(row.locator('button[data-settling="true"]')).toHaveCount(0);
  expect(await controlsOf(row), "the row's controls").toEqual([["row-open", null, false], ["row-action", "reply", false], ["row-action", "open", false], ["row-action", "read", false],
    ["row-more", null, false]]);
  await expect(rowButton(row, "reply")).toHaveText("Reply");
  if (phone) await row.dispatchEvent("contextmenu");
  else {
    await row.hover();
    await row.getByTestId("row-more").click();
  }
  const menu = page.getByTestId("row-menu");
  await expect(menu).toBeVisible();
  expect((await controlsOf(menu)).map(([, action, off]) => [action, off]), "the menu's entries").toEqual([["reply", false], ["open", false], ["read", false], ["pane", false], ["noise", false],
    ["copy", false]]);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);

  // Reply: the item's screen, the field holding the focus. What he types is his answer, letters that are keys of the page among them.
  await pressReply(page, row, phone);
  const item = page.getByTestId("item"), field = item.getByTestId("bar-text");
  await expect(item).toHaveAttribute("data-item", id, { timeout: ROW_WAIT_MS });
  await expect(field).toBeFocused();
  await page.keyboard.type(SAID);
  await expect(field).toHaveValue(SAID);
  await expect(item).toHaveAttribute("data-item", id);
  if (!phone) {
    // Escape leaves the field with its text; the item stands.
    await page.keyboard.press("Escape");
    await expect(field).not.toBeFocused();
    await expect(item).toHaveAttribute("data-item", id);
    await expect(field).toHaveValue(SAID);
  }
  await backToTheList(page, phone);

  if (!phone) {
    // R on the selected row is its Reply: the field holds the focus and what he typed, and its Send waits the settle time after his act.
    for (let turn = 0; turn < 12 && (await rowOf(page, id).getAttribute("data-selected")) !== "true"; turn += 1) await page.keyboard.press("j");
    await expect(rowOf(page, id)).toHaveAttribute("data-selected", "true");
    await expect(item).toHaveCount(0);
    await waitedOut(page, LIST_SETTLE_MS);
    await page.evaluate(watchSend, SEND_FRAMES);
    await page.keyboard.press("r");
    await expect(item).toHaveAttribute("data-item", id);
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(SAID);
    await expect(item.getByTestId("bar-send")).toBeEnabled();
    // The watch reads at each frame: the frame in which the Send takes a press is awaited before its frames are taken.
    await expect.poll(() => page.evaluate((name) => (Reflect.get(window, name) as [number, boolean, boolean][]).some(([, settling, disabled]) => !settling && !disabled), SEND_FRAMES)).toBe(true);
    const frames = await page.evaluate((name) => Reflect.get(window, name) as [number, boolean, boolean][], SEND_FRAMES);
    await page.evaluate((name) => Reflect.set(window, name, null), SEND_FRAMES);
    const first = frames[0], live = frames.find(([, settling, disabled]) => !settling && !disabled);
    expect([first?.[1], first?.[2]], "the Send's first frame: it waits, and takes no press").toEqual([true, true]);
    expect((live?.[0] ?? 0) - (first?.[0] ?? 0), "how long the Send waited after his key").toBeGreaterThanOrEqual(SETTLE_MS - 60);
    await page.keyboard.press("Escape");
    await backToTheList(page, phone);
  }

  // The row's own control opens the item as it opens any: the field is there with his words, and holds no focus.
  await waitedOut(page, LIST_SETTLE_MS);
  await rowOf(page, id).getByTestId("row-open").click({ position: ROW_START });
  await expect(item).toHaveAttribute("data-item", id);
  await expect(field).toHaveValue(SAID);
  await expect(field).not.toBeFocused();
  if (!phone) {
    // A digit, Y and N on the item's screen answer nothing: it has no option.
    for (const key of ["1", "y", "n"]) await page.keyboard.press(key);
    await expect(item).toHaveAttribute("data-item", id);
    await expect(field).toHaveValue(SAID);
  }
  expect(itemWrites(seen).filter((path) => !path.endsWith("/seen")), "the writes to any item").toEqual([]);
});

// The item's own screen: the question as its heading, and where the options
// would stand one line, the field of his answer and its Send, the filled
// button, disabled while the field is empty; no box of options, no Reply and
// no Chat, and no other control of the screen's own disabled. The count
// comes at 400 characters of hera's 500, in the room under the field that is
// always there, so that neither the Send nor anything under the bar moves
// (J117); one character past the limit Send is disabled, and the reason is
// drawn beside the count; a line break is refused the same way and never
// made a space. What he typed stands in the field after another item was in
// front, and after the page was loaded anew. Nothing is written.
test("itsScreenHasTheFieldWhereTheOptionsWouldStandAndSaysItsCountNearTheLimit", async ({ fresh }, info) => {
  test.setTimeout(TYPED_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  openForm(MENU);
  const { page, seen } = await wordsDevice(fresh);
  const row = question(page, MENU);
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await row.getAttribute("data-item")) ?? "", ask = (await row.getByTestId("row-line").textContent()) ?? "";
  await row.getByTestId("row-open").click({ position: ROW_START });
  const item = page.getByTestId("item"), field = item.getByTestId("bar-text"), send = item.getByTestId("bar-send");
  const count = item.getByTestId("bar-count"), line = item.getByTestId("bar-text-line");
  await expect(item).toHaveAttribute("data-item", id, { timeout: ROW_WAIT_MS });
  await expect(item).toHaveAttribute("data-bar", "options");
  await expect(item.getByTestId("panel-question")).toHaveText([ask]);
  await expect(item.getByTestId("bar")).toHaveAttribute("data-words", "true");
  await expect(item.getByTestId("bar-words")).toHaveText(WAITS);
  await expect(field).toHaveValue("");
  await expect(field).toHaveAccessibleName("Your answer");
  await expect(send).toHaveText("Send");
  await expect(send).toBeDisabled();
  await expect(item.locator('[data-testid="option"], [data-testid="bar-options"], [data-testid="item-options"], [data-testid="escape-reply"], [data-testid="escape-chat"], [data-testid="sheet"]')).toHaveCount(0);
  await expect(count).toHaveCount(0);
  await expect(line).toHaveCount(0);
  // The screen settled: but for the empty field's Send, none of its controls is disabled (the pass's two at the walk's ends apart, as on every item).
  await waitedOut(page, LIST_SETTLE_MS);
  await expect(item.locator('button[data-settling="true"]')).toHaveCount(0);
  expect((await controlsOf(item)).filter(([name, , off]) => off && name !== "item-prev" && name !== "item-next").map(([name]) => name), "the controls of the item's screen that are disabled").toEqual(["bar-send"]);

  // A text: Send takes a press. Where the Send and what stands under the bar are, before any count.
  await field.fill(SAID);
  await expect(send).toBeEnabled();
  const under = item.getByTestId("item-capture-toggle");
  const places = async (): Promise<number[][]> => [await boxOf(send), await boxOf(under), await boxOf(field)];
  const stood = await places();
  // Short of 400 no count; from 400 on the count, and nothing moved.
  await field.fill("x".repeat(399));
  await expect(send).toBeEnabled();
  await expect(count).toHaveCount(0);
  await field.fill("x".repeat(400));
  await expect(count).toHaveText("400 of 500 characters");
  expect(await places(), "the Send, what stands under the bar and the field, the count drawn").toEqual(stood);
  // At the limit it goes; one past it does not, and says why.
  await field.fill("x".repeat(500));
  await expect(count).toHaveText("500 of 500 characters");
  await expect(send).toBeEnabled();
  await expect(line).toHaveCount(0);
  await field.fill("x".repeat(501));
  await expect(count).toHaveText("501 of 500 characters");
  await expect(line).toHaveText(TOO_LONG);
  await expect(send).toBeDisabled();
  await expect(field).toHaveAttribute("aria-invalid", "true");
  expect(await places(), "the same, the reason drawn").toEqual(stood);
  // A line break is no part of one line: Shift-Return makes one, and Send is off with the reason.
  await field.fill("Use the staging lock");
  await field.press("Shift+Enter");
  await page.keyboard.type("and keep the index");
  await expect(field).toHaveValue("Use the staging lock\nand keep the index");
  await expect(line).toHaveText(ONE_LINE);
  await expect(send).toBeDisabled();
  // Return with nothing that can be sent sends nothing and adds no line.
  await field.press("Enter");
  await expect(field).toHaveValue("Use the staging lock\nand keep the index");

  // His words stand after another item was in front, and after the page was loaded anew.
  await field.fill(SAID);
  await expect(line).toHaveCount(0);
  await expect(send).toBeEnabled();
  await item.getByTestId("item-back").click();
  if (phone) await expect(item).toHaveCount(0);
  const other = page.locator('[data-testid="stream"] [data-testid="row"][data-item]:not([data-item="' + id + '"])').first();
  const otherId = (await other.getAttribute("data-item")) ?? "";
  // The list's rows wait their settle time after his step back, as after any act of his.
  await waitedOut(page, LIST_SETTLE_MS);
  await other.getByTestId("row-open").click({ position: ROW_START });
  await expect(item).toHaveAttribute("data-item", otherId);
  await expect(item.getByTestId("bar-text")).toHaveCount(0);
  if (phone) {
    await item.getByTestId("item-back").click();
    await expect(item).toHaveCount(0);
  }
  await waitedOut(page, LIST_SETTLE_MS);
  await rowOf(page, id).getByTestId("row-open").click({ position: ROW_START });
  await expect(item).toHaveAttribute("data-item", id);
  await expect(field).toHaveValue(SAID);
  await page.reload();
  // The page comes back on the item where the item stood alone, as on a phone, and beside its list otherwise.
  await expect(page.locator('[data-testid="item"][data-item="' + id + '"]').or(rowOf(page, id)).first()).toBeVisible({ timeout: ROW_WAIT_MS });
  if ((await item.count()) === 0) await rowOf(page, id).getByTestId("row-open").click({ position: ROW_START });
  await expect(item).toHaveAttribute("data-item", id);
  await expect(field).toHaveValue(SAID, { timeout: WRITE_WAIT_MS });
  await expect(send).toBeEnabled();
  expect(itemWrites(seen).filter((path) => !path.endsWith("/seen")), "the writes to any item").toEqual([]);
});

// The field's Send is the Reply's own call, under one answer id until hera
// has taken it. A call that is cut says so in the existing way, with his
// words kept in the field and Send live for them; hera's refusal of the
// text stands under the field in her words, the text kept; and sent once
// more, by Return in the field, hera holds it: the strip says so with its
// Undo. The three calls carry the same answer id, the same text and the
// digest of the question he saw. The answers to the call are the test's
// own, in hera's words, since hera holds another item under this id.
test("aSendThatIsCutOrRefusedSaysSoWithHisWordsKeptAndTheSameAnswerGoesAgainAndIsHeld", async ({ fresh, guard }, info) => {
  test.setTimeout(TYPED_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  openForm(MENU);
  const { page, seen } = await wordsDevice(fresh);
  const row = question(page, MENU);
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await row.getAttribute("data-item")) ?? "";
  const sent: Record<string, unknown>[] = [];
  let calls = 0;
  await page.route((url) => url.pathname === "/v1/items/" + id + "/reply" || url.pathname === "/v1/items/" + encodeURIComponent(id) + "/reply", async (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    sent.push(body);
    calls += 1;
    if (calls === 1) return route.abort("connectionreset");
    if (calls === 2) return route.fulfill({ status: 422, contentType: "application/json", body: JSON.stringify({ error: { code: "secret_text", reason: SECRET, args: {}, retry_after_s: null } }) });
    return route.fulfill({ status: 202, contentType: "application/json", body: JSON.stringify({ hold_id: "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b",
      due_at: new Date(Date.now() + 30_000).toISOString().replace(/\.\d+Z$/, ".000Z"), op: "reply", target: id, answer_id: null, message_id: body["message_id"], replayed: false,
      receipt: { state: "held", code: null, text: "Replied \u00B7 " + MENU + " \u00B7 Undo", at: null } }) });
  });
  await waitedOut(page, LIST_SETTLE_MS);
  await pressReply(page, row, phone);
  const item = page.getByTestId("item"), field = item.getByTestId("bar-text"), send = item.getByTestId("bar-send"), line = item.getByTestId("bar-text-line");
  await expect(item).toHaveAttribute("data-item", id, { timeout: ROW_WAIT_MS });
  await expect(field).toBeFocused();
  await page.keyboard.type(SAID);
  await waitedOut(page, SETTLE_MS);
  await expect(send).toBeEnabled();

  // The call is cut: it is said, his words stand, and Send takes a press for them again.
  await send.click();
  await expect.poll(() => sent.length).toBe(1);
  await expect(field).toHaveValue(SAID, { timeout: WRITE_WAIT_MS });
  await expect(send).toBeEnabled({ timeout: WRITE_WAIT_MS });
  await expect(line).toHaveText(NOT_SENT);
  await expect(page.getByTestId("strip-line")).toHaveText(NOT_SENT);
  // hera refuses the text for what it holds: her line under the field, the text kept.
  if (phone) await send.click();
  else {
    await field.focus();
    await page.keyboard.press(info.project.name.startsWith("chromium") ? "Control+Enter" : "Meta+Enter");
  }
  await expect(line).toHaveText(SECRET, { timeout: WRITE_WAIT_MS });
  await expect(page.getByTestId("strip-line")).toHaveText(SECRET);
  await expect(field).toHaveValue(SAID);
  await expect(send).toBeEnabled();
  // Sent once more, by Return in the field: hera holds it, and the strip says so with its Undo.
  await field.focus();
  await field.press("Enter");
  await expect(page.getByTestId("strip-undo")).toBeVisible({ timeout: WRITE_WAIT_MS });
  await expect(page.getByTestId("strip-line")).toContainText("Replied");
  await expect.poll(() => sent.length, "the calls made").toBe(3);
  expect(sent.map((body) => [Object.keys(body).sort().join(), body["text"]]), "each call's keys and text").toEqual([["display_digest,hold_ms,message_id,text", SAID],
    ["display_digest,hold_ms,message_id,text", SAID], ["display_digest,hold_ms,message_id,text", SAID]]);
  expect(new Set(sent.map((body) => body["message_id"])).size, "the answer ids of the three calls").toBe(1);
  expect(new Set(sent.map((body) => body["display_digest"])).size, "the digests of the three calls").toBe(1);
  await expect.poll(() => seen.responses("POST", "/reply").map((answer) => answer.status)).toEqual([422, 202]);
  expect(itemWrites(seen).filter((path) => !path.endsWith("/seen") && !path.endsWith("/reply")), "the other writes to any item").toEqual([]);
  // The browser's own lines for the cut call and for hera's 422 are the test's doing.
  expect(takeCutLines(guard)).toBeLessThanOrEqual(1);
  expect(guard.console.filter((written) => /status of 422/.test(written)).length).toBeLessThanOrEqual(1);
  guard.console.splice(0, guard.console.length, ...guard.console.filter((written) => !/status of 422/.test(written)));
});

// The whole way, on the fleet's own question of this kind: dev-ask stands in
// Pi's input form with a question and no options, and hera serves its item
// as she shapes it. Its row has the mark and Reply first; Reply opens the
// item with the field holding the focus; his words go by the field's Send,
// one Reply under his hold, which the strip says with its Undo; at the
// hold's end hera types them into the session's form, the session takes
// them, and the strip says `Recorded`; the row is gone from the list.
test("hisAnswerToTheFleetsOwnQuestionGoesByTheFieldAndHeraTypesItIntoTheSessionsForm", async ({ fresh }, info) => {
  test.setTimeout(TYPED_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  fleet(["pi-ask", "--end"]);
  const asked = fleet(["pi-ask"]);
  expect([asked.status, asked.stdout + asked.stderr], "dev-fleet pi-ask").toEqual([0, ASK + ": a question waits\n"]);
  try {
    const { page, seen } = await ownDevice(fresh, HOLD_S);
    const row = question(page, ASK);
    await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
    const id = (await row.getAttribute("data-item")) ?? "";
    await expect(markOf(row)).toHaveCount(1);
    await expect(row.getByTestId("row-mark").filter({ hasText: "answer at the terminal" })).toHaveCount(0);
    await expect(answersOf(row)).toHaveCount(0);
    await waitedOut(page, LIST_SETTLE_MS);
    expect(await controlsOf(row), "the row's controls").toEqual([["row-open", null, false], ["row-action", "reply", false], ["row-action", "open", false], ["row-action", "read", false],
      ["row-more", null, false]]);
    await pressReply(page, row, phone);
    const item = page.getByTestId("item"), its = page.locator('[data-testid="item"][data-item="' + id + '"]'), field = its.getByTestId("bar-text");
    await expect(item).toHaveAttribute("data-item", id, { timeout: ROW_WAIT_MS });
    await expect(its.getByTestId("bar-words")).toHaveText(WAITS);
    await expect(its.locator('[data-testid="option"], [data-testid="bar-options"], [data-testid="escape-reply"], [data-testid="escape-chat"]')).toHaveCount(0);
    await expect(field).toBeFocused();
    await page.keyboard.type(SAID);
    await waitedOut(page, SETTLE_MS);
    await its.getByTestId("bar-send").click();
    // Held: the strip says so with its Undo. Then hera types it, and the session takes it.
    await expect(page.getByTestId("strip-undo")).toBeVisible({ timeout: WRITE_WAIT_MS });
    await expect(page.getByTestId("strip-line")).toHaveText("Replied \u00B7 " + ASK);
    await expect(page.getByTestId("strip-line")).toContainText("Recorded", { timeout: HOLD_S * 1_000 + TYPED_IN_MS });
    await expect(rowOf(page, id), "the row, its question answered").toHaveCount(0);
    expect(seen.responses("POST", "/reply").map((answer) => answer.status), "hera's answers to the Reply").toEqual([202]);
    expect(seen.bodies("POST", "/reply").map((body) => (body as Record<string, unknown>)["text"]), "the text of the Reply").toEqual([SAID]);
    expect(itemWrites(seen).filter((path) => !path.endsWith("/seen") && !path.endsWith("/reply")), "the other writes to any item").toEqual([]);
  } finally {
    fleet(["pi-ask", "--end"]);
  }
});
