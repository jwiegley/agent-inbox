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
// Every case stands on the fleet's own session for such a question, dev-ask
// (`dev-fleet pi-ask`: a Pi session stopped in Pi's input form, with a
// question and no options), so the item is hera's as she shapes it and the
// Reply she is sent is typed into the session's form by her. Two answers of
// hera's that she gives on no demand are the last case's own, in her words:
// a call that is cut before it reaches her, and her refusal of a text for
// what it holds; the Send after them is hera's to take. Each case asks the
// question anew on a device of its own, and the session is taken away after
// it. The question that only words typed at its terminal answer, which the
// fleet cannot draw, keeps the form typed-row.spec.ts holds on its stand-in.
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { ASK, askedDevice, controlsOf, endAsk, pressReply } from "./support/ask";
import { answersOf, HOLD_S, itemWrites, LIST_SETTLE_MS, listedIds, question, ROW_START, ROW_WAIT_MS, rowButton, rowOf, SETTLE_MS, setVisibility, takeCutLines, takeSelectReports, waitedOut, WRITE_WAIT_MS }
  from "./support/page";
import { readEnv } from "./support/env";
import { openForm } from "./support/fleet";

// The row's mark, the line over the field, and the device's lines for a text that cannot be sent (src/core/lines.ts).
const MARK = "type an answer", WAITS = "The session waits for your typed answer.";
const TOO_LONG = "Too long: at most 500 characters.", ONE_LINE = "One line only: no line break or tab.";
// What he types, and hera's refusal of a text for what it holds, as her sanitizer words it.
const SAID = "Use the staging lock, and keep the index.";
const SECRET = "Not sent: the answer looks like it holds a secret; type it at the terminal";
// The page's line for a call that got no answer, under the field and on the strip: his Send sends it again.
const NOT_SENT = "Not sent \u00B7 Send";
// The fleet's session whose menu is a poll that offers its options.
const MENU = "dev-menu";
// How long a case may take: the fleet's passes and the page's waits.
const TYPED_TEST_MS = 300_000;
// How long hera may take to type his answer into the session's form once the hold has ended, and to read the session's record of it.
const TYPED_IN_MS = 30_000;

// The row's mark that its item takes his words, among whatever other marks the row bears.
function markOf(row: Locator): Locator {
  return row.getByTestId("row-mark").filter({ hasText: new RegExp("^" + MARK + "$") });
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

// The session is taken away after each case, whatever the case came to: the fleet that `up` starts has none.
test.afterEach(() => {
  if (readEnv().fleet) endAsk();
});

// The row, once the question is asked: with its one mark,
// `type an answer`, and no mark for its terminal; no option's button and no
// option listed. At its end Reply stands first, then Mark read, which stays
// (and Open between them until J253: the row's own control opens it), and
// its menu has Reply first; none is disabled once the list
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
  const { page, seen, id } = await askedDevice(fresh);
  const row = rowOf(page, id);
  await expect(row).toBeVisible();
  await expect(row).toHaveAttribute("data-kind", "poll");
  // A poll by its kind, and no poll to him: with no option to choose from it is tagged `ASK` (J236, CC-197).
  await expect(row.getByTestId("row-kind")).toHaveText("ASK");
  await expect(markOf(row)).toHaveCount(1);
  await expect(row.getByTestId("row-mark").filter({ hasText: "answer at the terminal" })).toHaveCount(0);
  await expect(row.locator('[data-testid="row-options"], [data-testid="row-listed"]')).toHaveCount(0);
  await expect(answersOf(row)).toHaveCount(0);

  // What the row offers, the list settled: Reply first, and nothing of it disabled.
  await waitedOut(page, LIST_SETTLE_MS);
  await expect(row.locator('button[data-settling="true"]')).toHaveCount(0);
  expect(await controlsOf(row), "the row's controls").toEqual([["row-open", null, false], ["row-action", "reply", false], ["row-action", "read", false], ["row-action", "flag", false], ["row-more", null, false]]);
  await expect(rowButton(row, "reply")).toHaveText("Reply");
  if (phone) await row.dispatchEvent("contextmenu");
  else {
    await row.hover();
    await row.getByTestId("row-more").click();
  }
  const menu = page.getByTestId("row-menu");
  await expect(menu).toBeVisible();
  expect((await controlsOf(menu)).map(([, action, off]) => [action, off]), "the menu's entries").toEqual([["reply", false], ["open", false], ["read", false], ["flag", false], ["pane", false], ["noise", false],
    ["copy", false]]);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);

  // Reply: the item's screen, the field holding the focus. What he types is his answer, letters that are keys of the page among them.
  await pressReply(page, row, phone);
  const item = page.getByTestId("item"), field = item.getByTestId("bar-text");
  await expect(item).toHaveAttribute("data-item", id, { timeout: ROW_WAIT_MS });
  await expect(field).toBeFocused();
  // Its own screen is headed as its row is tagged.
  await expect(item.getByTestId("item-header")).toHaveText(new RegExp("^ASK \\u00B7 " + ASK + " \\u00B7 hera \\u00B7 "));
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

// CC-278, John's J282: on his iPhone a tap on the field showed no keyboard. It rose, the item's screen drew the panel anew for the height it left,
// and the field he had tapped went with the old panel, and the keyboard with the field. No engine here has a keyboard: a window that grows as short
// as one leaves it stands in for it (chat-scroll.spec.ts), after his tap has given the field the focus. The field is then the same element, with the
// focus and his words, and is in the window. The page put away lets the focus go and gives none back by itself; a tap does, and the words stand.
// Read on the phone projects.
const KEYBOARD_WINDOW_PX = 480;
test("onAPhoneTheFieldKeepsTheFocusAsTheKeyboardRisesAndTakesItAgainAtATapOnceThePageWasPutAway", async ({ fresh }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: a keyboard on the screen");
  test.setTimeout(TYPED_TEST_MS);
  const { page, id } = await askedDevice(fresh);
  await rowOf(page, id).getByTestId("row-open").click({ position: ROW_START });
  const item = page.getByTestId("item"), field = item.getByTestId("bar-text"), size = page.viewportSize();
  if (size === null) throw new Error("the window has no size");
  await expect(item).toHaveAttribute("data-item", id, { timeout: ROW_WAIT_MS });
  await expect(field).not.toBeFocused();
  await field.evaluate((element) => { Reflect.set(window, "__field", element); });
  const same = (): Promise<boolean> => field.evaluate((element) => Reflect.get(window, "__field") === element);
  await field.tap();
  await expect(field).toBeFocused();
  await page.setViewportSize({ width: size.width, height: KEYBOARD_WINDOW_PX });
  await expect(page.locator(":root")).toHaveAttribute("data-keyboard", "open");
  await waitedOut(page, SETTLE_MS);
  expect(await same(), "the field he tapped still stands").toBe(true);
  await expect(field).toBeFocused();
  await expect(field).toBeInViewport({ ratio: 1 });
  await page.keyboard.type(SAID);
  await expect(field).toHaveValue(SAID);
  await page.setViewportSize(size);
  await expect(page.locator(":root")).not.toHaveAttribute("data-keyboard");
  expect(await same()).toBe(true);
  // Put away and shown again: the page gives the field no focus, and his tap does.
  await page.setViewportSize({ width: size.width, height: KEYBOARD_WINDOW_PX });
  await expect(page.locator(":root")).toHaveAttribute("data-keyboard", "open");
  await setVisibility(page, "hidden");
  await expect(field).not.toBeFocused();
  await page.setViewportSize(size);
  await setVisibility(page, "visible");
  await waitedOut(page, SETTLE_MS);
  await expect(field).not.toBeFocused();
  await field.tap();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(SAID);
});

// CC-278's review, on the phone projects: he comes to the question from the item beside it, by the bar's arrow, so that the screen laid another item
// out before it; and the question is six lines long, so that what an iPhone's keyboard leaves, 416 px, holds the bar, the question and the field and
// no more. The keyboard's stand-in here is the visual viewport alone made as short, the window left whole, as iOS has it. The field is the element he
// tapped still, and it and its Send are in sight, each what a finger there lands on; the question above scrolls back into sight; and once the
// keyboard has gone everything stands where it stood.
const KEYBOARD_LEAVES_PX = 416;
test("onAPhoneTheFieldAndItsSendAreInSightOverTheKeyboardUnderAQuestionOfSixLines", async ({ fresh, guard, browserName }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: a keyboard on the screen");
  test.setTimeout(TYPED_TEST_MS);
  const { page, id } = await askedDevice(fresh);
  // The list held to its polls: a chat's row opens a chat, and a step to a question from there draws the item's screen anew.
  await page.getByTestId("filter-open").click();
  await page.locator('[data-testid="filter-kind"]').first().waitFor();
  for (const kind of ["poll", "ask"]) await page.locator('[data-testid="filter-kind"][data-kind="' + kind + '"]').check();
  await page.getByTestId("filter-done").click();
  await expect(page.getByTestId("filter-bar")).toBeVisible();
  const items = await listedIds(page), at = items.indexOf(id), below = items[at + 1], beside = below ?? items[at - 1];
  if (at < 0 || beside === undefined) throw new Error("no item stands beside the question");
  await rowOf(page, beside).getByTestId("row-open").click({ position: ROW_START });
  const item = page.getByTestId("item"), field = item.getByTestId("bar-text"), send = item.getByTestId("bar-send");
  await expect(item).toHaveAttribute("data-item", beside, { timeout: ROW_WAIT_MS });
  await item.getByTestId(below === undefined ? "item-next" : "item-prev").tap();
  await expect(item).toHaveAttribute("data-item", id, { timeout: ROW_WAIT_MS });
  await expect(field).toBeVisible();
  // The fleet asks one question, of a line or two: its heading is made longer in the page, to the six lines a heading shows whole.
  const heading = item.locator(".item-ask");
  await heading.evaluate((element) => {
    const said = element.textContent ?? "", line = parseFloat(getComputedStyle(element).lineHeight);
    while (element.getBoundingClientRect().height < 5.5 * line) element.firstChild!.textContent += " " + said;
  });
  await field.evaluate((element) => { Reflect.set(window, "__field", element); });
  const keyboard = (left: number | null): Promise<void> => page.evaluate((height) => {
    const seen = window.visualViewport;
    if (seen === null) throw new Error("no visual viewport");
    if (height === null) Reflect.deleteProperty(seen, "height");
    else Object.defineProperty(seen, "height", { configurable: true, get: () => height });
    seen.dispatchEvent(new Event("resize"));
  }, left);
  const stood = [await boxOf(heading), await boxOf(field), await boxOf(send)];
  await field.tap();
  await expect(field).toBeFocused();
  await keyboard(KEYBOARD_LEAVES_PX);
  await expect(page.locator(":root")).toHaveAttribute("data-keyboard", "open");
  await waitedOut(page, SETTLE_MS);
  expect(await field.evaluate((element) => Reflect.get(window, "__field") === element), "the field he tapped still stands").toBe(true);
  await expect(field).toBeFocused();
  await page.keyboard.type(SAID);
  // Each is whole between the bar and the keyboard, and is what a finger at its middle lands on.
  const bar = await boxOf(item.locator(":scope > .bar"));
  for (const part of [field, send]) {
    const [, top = 0, , height = 0] = await boxOf(part);
    expect([top >= bar[1]! + bar[3]!, top + height <= KEYBOARD_LEAVES_PX], "in sight, from " + String(top) + " to " + String(top + height)).toEqual([true, true]);
    expect(await part.evaluate((element) => {
      const box = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    })).toBe(true);
  }
  await expect(send).toBeEnabled();
  await heading.evaluate((element) => element.scrollIntoView({ block: "start" }));
  expect((await boxOf(heading))[1], "the question's top is under the bar again").toBeGreaterThanOrEqual(bar[1]! + bar[3]!);
  await expect(field).toHaveValue(SAID);
  await field.evaluate((element) => { element.blur(); });
  await keyboard(null);
  await expect(page.locator(":root")).not.toHaveAttribute("data-keyboard");
  await waitedOut(page, SETTLE_MS);
  expect([await boxOf(heading), await boxOf(field), await boxOf(send)], "everything stands where it stood").toEqual(stood);
  await takeSelectReports(guard, browserName, 1);
});

// CC-278's review: the question ends while he has it open. The field he saw stays where it stood with his words in it (John's word of 2026-12-03),
// takes no word more, and is drawn as a control that is disabled, where it read as a box to type in and a tap on it brought no caret; the line at the
// screen's head says what became of the question.
test("theFieldOfAQuestionThatEndedUnderHimStandsWhereItStoodAndReadsAsDisabled", async ({ fresh }) => {
  test.setTimeout(TYPED_TEST_MS);
  const { page, id } = await askedDevice(fresh);
  await rowOf(page, id).getByTestId("row-open").click({ position: ROW_START });
  const item = page.getByTestId("item"), field = item.getByTestId("bar-text"), kept = item.locator('.panel-kept[data-seen="true"] textarea');
  await expect(item).toHaveAttribute("data-item", id, { timeout: ROW_WAIT_MS });
  await field.fill(SAID);
  await field.evaluate((element) => { element.blur(); });
  await waitedOut(page, SETTLE_MS);
  const stood = await boxOf(field);
  expect(await field.evaluate((element) => getComputedStyle(element).opacity)).toBe("1");
  endAsk();
  await expect(kept).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(item.getByTestId("item-was").getByTestId("bar")).toBeVisible();
  expect(await boxOf(kept)).toEqual(stood);
  await expect(kept).toHaveValue(SAID);
  expect(await kept.evaluate((element) => [getComputedStyle(element).opacity, getComputedStyle(element.previousElementSibling!).opacity])).toEqual(["0.5", "0.5"]);
  await page.mouse.click(stood[0]! + stood[2]! / 2, stood[1]! + stood[3]! / 2);
  await expect(kept).not.toBeFocused();
});

// CC-210. The filter by kind knows the question from a poll: beside dev-ask's
// question, tagged `ASK`, stands dev-menu's menu, a poll that offers its
// options. The filter's form offers `ASK` after `POLL`, each under the tag
// its rows bear. `POLL` alone shows the menu's row and no row tagged `ASK`;
// `ASK` alone shows the question's row and no row of another tag; the two
// together show both, and the bar names them in that order. The title's
// count is what it was under each, since a filter changes what is shown and
// nothing that is counted. The form is opened once, and each choice is the
// list's filter at once, behind it. Nothing is written.
test("theFilterByKindShowsAQuestionWithNoOptionUnderAskAndNotUnderPoll", async ({ fresh, guard, browserName }) => {
  test.setTimeout(TYPED_TEST_MS);
  openForm(MENU);
  const { page, seen, id } = await askedDevice(fresh);
  const asked = rowOf(page, id), menu = question(page, MENU);
  await expect(asked.getByTestId("row-kind")).toHaveText("ASK");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(menu.getByTestId("row-kind")).toHaveText("POLL");
  const menuId = (await menu.getAttribute("data-item")) ?? "";
  const title = page.getByTestId("stream-title"), titled = (await title.textContent()) ?? "";
  const bar = page.getByTestId("filter-bar");
  // The tags of the rows that the list shows, each item's row once.
  const tags = (): Promise<string[]> => page.locator('[data-testid="stream"] [data-testid="row"][data-item] [data-testid="row-kind"]').allTextContents();
  const kind = (name: string): Locator => page.locator('[data-testid="filter-kind"][data-kind="' + name + '"]');

  await page.getByTestId("filter-open").click();
  await expect(page.getByTestId("filter-sheet")).toBeVisible();
  const offered = await page.getByTestId("filter-kind").evaluateAll((boxes) => boxes.map((box) => [box.getAttribute("data-kind"), (box.closest("label")?.textContent ?? "").trim()]));
  expect(offered.slice(0, 2), "the first two kinds that the form offers, each with its tag").toEqual([["poll", "POLL"], ["ask", "ASK"]]);

  // `POLL`: the menu's row, and no question that lists no option.
  await kind("poll").check();
  await expect(bar).toHaveText(/^Filtered: POLL \u00B7 \d+ hidden \(\d+ blocking\)/);
  await expect(asked).toHaveCount(0);
  await expect(rowOf(page, menuId)).toHaveCount(1);
  expect([...new Set(await tags())], "the tags of the rows under `POLL`").toEqual(["POLL"]);
  await expect(title).toHaveText(titled);

  // `ASK` alone: the question's row, and no poll.
  await kind("ask").check();
  await kind("poll").uncheck();
  await expect(bar).toHaveText(/^Filtered: ASK \u00B7 \d+ hidden \(\d+ blocking\)/);
  await expect(asked).toHaveCount(1);
  await expect(rowOf(page, menuId)).toHaveCount(0);
  expect([...new Set(await tags())], "the tags of the rows under `ASK`").toEqual(["ASK"]);
  await expect(title).toHaveText(titled);

  // Both: each row, and the bar names the poll first.
  await kind("poll").check();
  await expect(bar).toHaveText(/^Filtered: POLL, ASK \u00B7 \d+ hidden \(\d+ blocking\)/);
  await expect(asked).toHaveCount(1);
  await expect(rowOf(page, menuId)).toHaveCount(1);
  expect([...new Set(await tags())].sort(), "the tags of the rows under both").toEqual(["ASK", "POLL"]);
  await expect(title).toHaveText(titled);

  await page.getByTestId("filter-done").click();
  await page.getByTestId("filter-clear").click();
  await expect(bar).toHaveCount(0);
  await expect(asked).toBeVisible();
  expect(itemWrites(seen), "the writes to any item").toEqual([]);
  // The form was drawn once: the engine's own reports for its selects are taken out of the guard.
  await takeSelectReports(guard, browserName, 1);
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
  const { page, seen, id } = await askedDevice(fresh);
  const row = rowOf(page, id);
  await expect(row).toBeVisible();
  const ask = (await row.getByTestId("row-line").textContent()) ?? "";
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

  // The item's menu: every entry can be pressed, the chat with the session among them, which says there that a question is open (CC-170).
  await item.getByTestId("item-menu").click();
  await expect(page.getByTestId("menu-copy")).toBeVisible();
  expect(await page.locator('[data-testid^="menu-"]').evaluateAll((all) => all.map((one) => [one.getAttribute("data-testid"), (one as HTMLButtonElement).disabled])), "the menu's entries")
    .toEqual([["menu-read", false], ["menu-flag", false], ["menu-noise", false], ["menu-copy", false], ["menu-chat", false]]);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("menu-copy")).toHaveCount(0);

  // A text: Send takes a press. Where the Send, the bar and the field are, before any count.
  await field.fill(SAID);
  await expect(send).toBeEnabled();
  const places = async (): Promise<number[][]> => [await boxOf(send), await boxOf(item.getByTestId("bar")), await boxOf(field)];
  const stood = await places();
  // Short of 400 no count; from 400 on the count, and nothing moved.
  await field.fill("x".repeat(399));
  await expect(send).toBeEnabled();
  await expect(count).toHaveCount(0);
  await field.fill("x".repeat(400));
  await expect(count).toHaveText("400 of 500 characters");
  expect(await places(), "the Send, the bar and the field, the count drawn").toEqual(stood);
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
// more, by Return in the field, hera takes it: one Reply under his hold,
// which the strip says with its Undo; at the hold's end she types his words
// into the session's form, the session takes them, and the strip says
// `Recorded`; the row is gone from the list. The three calls carry the same
// answer id, the same text and the digest of the question he saw. The cut
// and the refusal are the test's own, the refusal in hera's words; the
// third call is hera's.
test("aSendThatIsCutOrRefusedSaysSoWithHisWordsKeptAndSentAgainHeraTypesItIntoTheSessionsForm", async ({ fresh, guard }, info) => {
  test.setTimeout(TYPED_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const { page, seen, id } = await askedDevice(fresh);
  const row = rowOf(page, id);
  await expect(row).toBeVisible();
  const sent: Record<string, unknown>[] = [];
  let calls = 0;
  await page.route((url) => url.pathname === "/v1/items/" + id + "/reply" || url.pathname === "/v1/items/" + encodeURIComponent(id) + "/reply", async (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    sent.push(body);
    calls += 1;
    if (calls === 1) return route.abort("connectionreset");
    if (calls === 2) return route.fulfill({ status: 422, contentType: "application/json", body: JSON.stringify({ error: { code: "secret_text", reason: SECRET, args: {}, retry_after_s: null } }) });
    return route.fallback();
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
  // Sent once more, by Return in the field: hera holds it, and the strip says so with its Undo. Then she types it, and the session takes it.
  await field.focus();
  await field.press("Enter");
  await expect(page.getByTestId("strip-undo")).toBeVisible({ timeout: WRITE_WAIT_MS });
  await expect(page.getByTestId("strip-line")).toHaveText("Replied \u00B7 " + ASK);
  await expect.poll(() => sent.length, "the calls made").toBe(3);
  await expect(page.getByTestId("strip-line")).toContainText("Recorded", { timeout: HOLD_S * 1_000 + TYPED_IN_MS });
  await expect(rowOf(page, id), "the row, its question answered").toHaveCount(0);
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
