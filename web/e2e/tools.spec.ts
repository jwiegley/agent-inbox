// The tools over the Inbox's list, in a browser (src/core/stream/tools.ts;
// J141 as the lead applied it on 2026-12-04, under J117): Filter and Select
// are drawn only while each can be used, in a room that is kept, and none
// comes or goes under a pointer that rests on its place.
//
// Each case pairs a device of its own and says, for that device alone, which
// of hera's items are rows of its Inbox: every other item of a sync is
// served to it as one a conductor says, which is no row of the Inbox (J125),
// and hera's items stand as they are (`listOnly`). What comes afterwards,
// by the stream, comes as hera sends it.
//
// - A notice comes and goes under a mouse at rest on Filter: Select comes
//   after Filter and goes again, Filter does not move a pixel, and no row
//   that stood moves. On a phone, where no pointer rests, the same is held
//   of the boxes.
// - The list's one row is answered by its own button: the tools go with it,
//   and where the pointer stands there is no control, only the line of an
//   empty list.
// - A first row comes to an empty list. With a mouse at rest where Filter
//   would stand, no tool is drawn until it has left; with one at rest on the
//   empty list's line, nothing comes under it but the row itself. On a
//   phone the tools come with the row.
// - A notice comes while a mouse rests in the tools' room where Select will
//   stand, so that Select is held off; the key map is opened and shut over
//   the mouse. Select is not drawn while the sheet stands nor once it has
//   gone, a press at rest turns no mode on, and Select comes where the mouse
//   rested once the mouse has left the room by a move of his, made under
//   the key map opened again (audit-60c, finding 5: a sheet's coming under
//   the mouse is no leaving of his).
// - A mouse rests on Filter, the key map comes over it, and under the key
//   map the mouse moves along the tools' line to where Select will stand.
//   A notice comes: Select is not drawn under the mouse, under the sheet
//   or once it has gone, and a press at rest turns no mode on (audit-62,
//   F1: a covered pointer that moves inside the room is in the room, and
//   on Filter no more).
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { expect, pairIn, test } from "./fixtures";
import { declaredPoll, KEEP, noNotice, noticeRow, PROSE, raiseNotice } from "./support/appPage";
import { objectOf } from "./support/digest";
import { scan } from "./support/fleet";
import { uniqueName } from "./support/gateway";
import { alterOpenItems, HAND_MS, openStream, pressAtRest, rowButton, rowOf, ROW_WAIT_MS, takeSelectReports } from "./support/page";

// How long a state that must not change is looked at: longer than the list's own settle times.
const STANDS_MS = 2_000;
// A test of the tools: a pairing, the fleet's items read, and what hera sends at a pass of the scanner's stand-in.
const TOOLS_TEST_MS = 240_000;

// For every page of `context`: of the items a sync brings, and of the open items that a newly paired device reads before its first sync
// (`alterOpenItems`), only those `keeps` says are rows of the Inbox. Each other is served as one a conductor
// says. An event that is no item's, and one that could not be read, is passed on as it is.
async function listOnly(context: BrowserContext, keeps: (item: Record<string, unknown>) => boolean): Promise<void> {
  const servedAs = (data: Record<string, unknown>): Record<string, unknown> => (keeps(data) ? data : { ...data, asker: { ...objectOf(data["asker"]), conductor: "director" } });
  await context.route("**/v1/sync*", async (route) => {
    const response = await route.fetch();
    if (!response.ok()) return route.fulfill({ response });
    const sync = objectOf(await response.json());
    const events = (Array.isArray(sync["events"]) ? sync["events"] as unknown[] : []).map((one) => {
      if (typeof one !== "object" || one === null || objectOf(one)["type"] !== "item") return one;
      const event = objectOf(one);
      return { ...event, data: servedAs(objectOf(event["data"])) };
    });
    return route.fulfill({ status: response.status(), contentType: "application/json", body: JSON.stringify({ ...sync, events }) });
  });
  await alterOpenItems(context, servedAs);
}

const filterOf = (page: Page): Locator => page.getByTestId("filter-open");
const selectOf = (page: Page): Locator => page.getByTestId("stream-select");
const roomOf = (page: Page): Locator => page.getByTestId("stream-tools");

// Where `of` stands in the window, as the browser lays it out, to the hundredth of a pixel.
async function boxOf(of: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await of.boundingBox();
  if (box === null) throw new Error("what is measured is not drawn");
  const round = (value: number): number => Math.round(value * 100) / 100;
  return { x: round(box.x), y: round(box.y), width: round(box.width), height: round(box.height) };
}

// The top and the height of each of the list's rows of an item, by the item's id.
function rowsOf(page: Page): Promise<Record<string, [number, number]>> {
  return page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-testid="row"][data-item]')].map((row) => {
    const box = row.getBoundingClientRect();
    return [row.getAttribute("data-item") ?? "", [Math.round(box.top * 100) / 100, Math.round(box.height * 100) / 100] as [number, number]];
  })));
}

// What stands at the point `at` of the window: the test ids of the element there and of each element it stands in, innermost first, and whether
// any of them is a control.
function standsAt(page: Page, at: { x: number; y: number }): Promise<{ ids: string[]; control: boolean }> {
  return page.evaluate((point) => {
    const ids: string[] = [];
    let control = false;
    for (let found = document.elementFromPoint(point.x, point.y); found !== null; found = found.parentElement) {
      const id = found.getAttribute("data-testid");
      if (id !== null) ids.push(id);
      if (found.matches('button, a, input, select, textarea, [role="button"], [tabindex="0"]')) control = true;
    }
    return { ids, control };
  }, at);
}

test("aNoticeComingAndGoingBringsAndTakesSelectAndMovesNeitherFilterNorARow", async ({ fresh }, info) => {
  test.setTimeout(TOOLS_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const reason = "tools " + info.project.name + " " + String(Date.now());
  // No notice of the fleet's is a row at the open: the one that comes is this test's, by the stream.
  noNotice();
  scan();
  await listOnly(fresh, (item) => item["kind"] !== "notice" || JSON.stringify(item).includes(reason));
  try {
    const { page } = await pairIn(fresh, uniqueName("tools"));
    await openStream(page);
    const filter = filterOf(page), select = selectOf(page);
    await expect(page.locator('[data-testid="row"][data-item]').first(), "the fleet's questions are rows").toBeVisible({ timeout: ROW_WAIT_MS });
    await expect(filter).toBeVisible();
    await expect(page.locator('[data-testid="row"][data-kind="notice"]'), "no notice is a row").toHaveCount(0);
    await expect(select, "Select is not drawn over a list with no notice").toHaveCount(0);
    await expect(page.getByTestId("select-read")).toHaveCount(0);
    const at = await boxOf(filter);
    if (!phone) await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await page.waitForTimeout(STANDS_MS);
    const before = { filter: await boxOf(filter), rows: await rowsOf(page), room: await boxOf(roomOf(page)) };

    // The notice comes: Select is drawn after Filter, on its line; Filter and the room are where they were, and so is every row that stood.
    raiseNotice(reason);
    const notice = noticeRow(page, reason);
    await expect(notice).toBeVisible({ timeout: ROW_WAIT_MS });
    await expect(select).toBeVisible();
    await expect(select).toHaveText("Select");
    const beside = await boxOf(select);
    expect([beside.x >= before.filter.x + before.filter.width, beside.y + beside.height <= before.room.y + before.room.height + 0.5], "Select stands after Filter, in the room").toEqual([true, true]);
    expect([await boxOf(filter), await boxOf(roomOf(page))], "Filter and the tools' room, with Select beside it").toEqual([before.filter, before.room]);
    expect(Object.fromEntries(Object.entries(await rowsOf(page)).filter(([id]) => id in before.rows)), "the rows that stood, with the notice listed").toEqual(before.rows);
    await page.waitForTimeout(STANDS_MS);
    await expect(select).toBeVisible();

    // And goes, by hera's hand: Select goes with it, and nothing else moves.
    noNotice();
    scan();
    await expect(notice).toHaveCount(0, { timeout: ROW_WAIT_MS });
    await expect(select).toHaveCount(0, { timeout: ROW_WAIT_MS });
    await expect(page.getByTestId("filter-room")).toHaveCount(0);
    await page.waitForTimeout(STANDS_MS);
    expect([await boxOf(filter), await boxOf(roomOf(page))], "Filter and the tools' room, with Select gone").toEqual([before.filter, before.room]);
    expect(Object.fromEntries(Object.entries(await rowsOf(page)).filter(([id]) => id in before.rows)), "the rows that stood, with the notice gone").toEqual(before.rows);
    await expect(select).toHaveCount(0);
  } finally {
    noNotice();
  }
});

test("theLastRowAnsweredTakesTheToolsAndLeavesNoControlUnderThePointer", async ({ fresh }, info) => {
  test.setTimeout(TOOLS_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const ask = "Keep the fixture tools for " + info.project.name + " at " + String(Date.now()) + "?";
  const id = declaredPoll(ask);
  // The list holds this test's poll and nothing else.
  await listOnly(fresh, (item) => item["id"] === id);
  const { page } = await pairIn(fresh, uniqueName("tools"));
  await openStream(page);
  const row = rowOf(page, id), filter = filterOf(page);
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(page.locator('[data-testid="row"]'), "the one row of the list").toHaveCount(1);
  await expect(filter).toBeVisible();
  await expect(selectOf(page), "no notice, no Select").toHaveCount(0);
  const room = await boxOf(roomOf(page));

  // His own answer, on the row's button: the row leaves at the press, and the list is empty.
  const keep = rowButton(row, "answer:A");
  await expect(keep).toHaveText(KEEP);
  await expect(keep).toBeEnabled({ timeout: ROW_WAIT_MS });
  const pressed = await boxOf(keep), point = { x: pressed.x + pressed.width / 2, y: pressed.y + pressed.height / 2 };
  // A hand's time on the row before the press: the list takes none on a row that has only just come under a pointer.
  await page.waitForTimeout(HAND_MS);
  if (phone) await keep.tap();
  else {
    await page.mouse.move(point.x, point.y);
    await page.waitForTimeout(HAND_MS);
    await page.mouse.click(point.x, point.y);
  }
  await expect(page.getByTestId("strip-line")).toHaveText("Answered " + KEEP + " \u00B7 " + PROSE);
  await expect(row).toHaveCount(0);
  await expect(page.getByTestId("stream-clear")).toBeVisible();
  // The tools are gone, both, with no room kept for Filter and nothing in their place: the room itself stands, as tall as it was, and empty.
  await expect(filter).toHaveCount(0);
  await expect(selectOf(page)).toHaveCount(0);
  await expect(page.getByTestId("filter-room")).toHaveCount(0);
  expect([await boxOf(roomOf(page)), await roomOf(page).evaluate((own) => own.childElementCount)], "the tools' room, empty").toEqual([room, 0]);
  // Where he pressed there is no control now, only the list and its line for nothing left.
  const under = await standsAt(page, point);
  expect([under.control, under.ids.some((found) => found === "row" || found === "row-action" || found === "filter-open" || found === "stream-select")],
    "what stands where he pressed: " + JSON.stringify(under.ids)).toEqual([false, false]);
  await page.waitForTimeout(STANDS_MS);
  expect((await standsAt(page, point)).control, "no control comes there by itself").toBe(false);
  await expect(page.getByTestId("strip-line")).toHaveText("\u2713 Recorded", { timeout: ROW_WAIT_MS });
  // What hera sends afterwards is a row as any other, the session's chat among it, and brings Filter with it: the tools stand exactly while a row does.
  expect(await filter.count(), "Filter stands exactly while the list draws a row").toBe(await page.locator('[data-testid="row"]').count() > 0 ? 1 : 0);
});

test("aFirstRowComingToAnEmptyListBringsNoControlUnderAPointerAtRest", async ({ fresh, guard, browserName }, info) => {
  test.setTimeout(TOOLS_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  // Nothing of the fleet's is a row at the open: the list is empty, and reads so. The rows that come are this test's own polls, whatever sync
  // or frame brings them.
  const mine = "Keep the fixture tools of " + info.project.name + " at " + String(Date.now());
  // The reason of the notice that comes last, once the test has made it.
  const held: { reason: string | null } = { reason: null };
  await listOnly(fresh, (item) => String(item["ask"]).startsWith(mine) || (held.reason !== null && JSON.stringify(item).includes(held.reason)));
  const { page } = await pairIn(fresh, uniqueName("tools"));
  await openStream(page);
  const filter = filterOf(page), clear = page.getByTestId("stream-clear");
  await expect(clear).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(page.locator('[data-testid="row"]')).toHaveCount(0);
  await expect(filter, "no tool over an empty list").toHaveCount(0);
  await expect(selectOf(page)).toHaveCount(0);
  const room = await boxOf(roomOf(page)), line = await boxOf(clear);
  expect(room.height, "the tools' room is kept over an empty list, a control's height and more").toBeGreaterThanOrEqual(40);
  expect(line.y, "the empty list's line stands under the room").toBeGreaterThanOrEqual(room.y + room.height - 0.5);

  // A mouse at rest where Filter would stand, at the room's start.
  const inRoom = { x: room.x + 40, y: room.y + room.height / 2 };
  if (!phone) await page.mouse.move(inRoom.x, inRoom.y);
  const first = declaredPoll(mine + ", its first row?");
  const row = rowOf(page, first);
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  expect(await boxOf(roomOf(page)), "the room, with the row under it").toEqual(room);
  if (phone) {
    // No pointer rests on a phone: the tool comes with the row, in the room that was kept, and the row stands under it.
    await expect(filter).toBeVisible();
    expect((await boxOf(row)).y, "the row stands under the room").toBeGreaterThanOrEqual(room.y + room.height - 0.5);
    return;
  }
  // No tool comes under the pointer: not at once, and not while it rests there.
  await expect(filter).toHaveCount(0);
  expect((await standsAt(page, inRoom)).control, "no control under the pointer in the room").toBe(false);
  await page.waitForTimeout(STANDS_MS);
  await expect(filter).toHaveCount(0);
  expect((await standsAt(page, inRoom)).control).toBe(false);
  // Moved within the room, it is still on the place: nothing comes.
  await page.mouse.move(inRoom.x + 30, inRoom.y);
  await page.waitForTimeout(500);
  await expect(filter).toHaveCount(0);
  // Once it has left the room, onto the list's foot, Filter is drawn, at the room's start, and can be pressed.
  const size = page.viewportSize();
  await page.mouse.move(room.x + room.width / 2, (size?.height ?? 900) - 40);
  await expect(filter).toBeVisible();
  expect(await boxOf(roomOf(page)), "the room, with Filter in it").toEqual(room);
  await filter.click();
  await expect(page.getByTestId("filter-sheet")).toBeVisible();
  // The form holds the parts the one row offers, and no select that cannot be opened.
  expect(await page.getByTestId("filter-sheet").locator("select").evaluateAll((all) => all.map((one) => [(one as HTMLSelectElement).disabled, (one as HTMLSelectElement).options.length > 1])),
    "each select of the form can be opened and offers a choice").not.toContainEqual([true, expect.anything()]);
  await expect(page.getByTestId("filter-sheet").locator(".option-reason")).toHaveCount(0);
  // WebKit reports each select the form drew (support/page.ts): as many as the one row gives a choice for, which the test takes at its end.
  const selects = await page.getByTestId("filter-sheet").locator("select").count();
  expect(selects, "the selects of a form over one row: its host's, and its group's where it has one").toBeLessThanOrEqual(2);
  await page.getByTestId("filter-done").click();

  // And a second row, with the mouse at rest on the list under the first: nothing comes under it but a row.
  const foot = await boxOf(row), under = { x: foot.x + foot.width / 2, y: foot.y + foot.height + 30 }, stood = await boxOf(filter);
  await page.mouse.move(under.x, under.y);
  await page.waitForTimeout(500);
  // It is a notice of the test's own, since a session's second question would take the place of its first; and Select comes with it, after Filter.
  const reason = "tools second " + info.project.name + " " + String(Date.now());
  held.reason = reason;
  try {
    raiseNotice(reason);
    await expect(noticeRow(page, reason)).toBeVisible({ timeout: ROW_WAIT_MS });
    const there = await standsAt(page, under);
    expect(!there.control || there.ids.includes("row"), "a control under the pointer is the new row's own: " + JSON.stringify(there.ids)).toBe(true);
    await expect(selectOf(page)).toBeVisible();
    expect([await boxOf(filter), await boxOf(row)], "Filter and the first row, with the second under it").toEqual([stood, foot]);
  } finally {
    noNotice();
  }
  await takeSelectReports(guard, browserName, 1, selects);
});

// audit-60c's finding 5, fixed 2026-12-19 (CC-219): the tools took a sheet's coming for his leaving. An engine tells
// the tools' room that the mouse left it when the key map, a dialog over the whole page, comes to stand under the
// mouse, though the mouse has not moved; the screen marked the mouse as gone, and what is drawn of the tools then
// followed what the list wanted (src/core/stream/tools.ts). So with a notice come while his mouse rested where Select
// would stand, which holds Select off, `?` and then Escape left Select standing under the unmoved mouse, and a press
// at rest turned its mode on. Whether he left is judged by where the mouse is, as the list judges it (`ToolsRest`;
// `leftByHisHand` of src/core/stream/pointers.ts).
//
// The fleet's questions are rows and no notice is: Filter stands, and no Select. The mouse comes to rest in the room,
// after Filter. A notice of the test's own comes by the stream: Select is wanted and is not drawn. The key map is
// opened, stands a second and a half, and is shut by Escape: no Select is drawn in any of it, no control stands at
// the mouse's point, and a press there with no move turns no mode on. Then the key map is opened again and the mouse
// moves under it onto the list's foot, a leaving of his that no engine tells the room of: Select is drawn, the key
// map still open, and where it stands is where the mouse rested. (Before the fix Select was drawn under the open key
// map the first time; with the following of a covered pointer taken out, it was not drawn when the mouse had left.)
test("aSelectHeldOffUnderAMouseAtRestStaysOffThroughTheKeyMapAndComesOnceTheMouseHasLeftTheRoom", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "a mouse at rest: on a phone no pointer rests, and Select comes with its notice");
  test.setTimeout(TOOLS_TEST_MS);
  const reason = "tools sheet " + info.project.name + " " + String(Date.now());
  // No notice of the fleet's is a row at the open: the one that comes is this test's, by the stream.
  noNotice();
  scan();
  await listOnly(fresh, (item) => item["kind"] !== "notice" || JSON.stringify(item).includes(reason));
  try {
    const { page } = await pairIn(fresh, uniqueName("tools"));
    await openStream(page);
    const filter = filterOf(page), select = selectOf(page), mode = page.getByTestId("select-read");
    const sheet = page.locator('[data-testid="sheet"][data-sheet="keys"]');
    await expect(page.locator('[data-testid="row"][data-item]').first(), "the fleet's questions are rows").toBeVisible({ timeout: ROW_WAIT_MS });
    await expect(filter).toBeVisible();
    await expect(page.locator('[data-testid="row"][data-kind="notice"]'), "no notice is a row").toHaveCount(0);
    await expect(select, "Select is not drawn over a list with no notice").toHaveCount(0);
    // The mouse comes to rest in the room, a little way after Filter: on no control, and on the room itself.
    const stood = await boxOf(filter), room = await boxOf(roomOf(page));
    const at = { x: stood.x + stood.width + 40, y: stood.y + stood.height / 2 };
    await page.mouse.move(at.x, at.y + 6);
    await page.mouse.move(at.x, at.y, { steps: 2 });
    const rests = await standsAt(page, at);
    expect([rests.control, rests.ids[0]], "what stands where the mouse rests: the tools' room, and no control").toEqual([false, "stream-tools"]);
    await page.waitForTimeout(500);

    // The notice comes: Select is wanted, and is held off under the mouse at rest.
    raiseNotice(reason);
    await expect(noticeRow(page, reason)).toBeVisible({ timeout: ROW_WAIT_MS });
    await page.waitForTimeout(STANDS_MS);
    await expect(select, "Select, held off under the mouse at rest in the room").toHaveCount(0);

    // The key map is opened and shut over the mouse, which does not move.
    await page.keyboard.press("?");
    await expect(sheet, "the key map, over the page").toBeVisible();
    await page.waitForTimeout(1_500);
    await expect(select, "Select, while the key map stands over the mouse at rest").toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(sheet, "the key map, shut").toHaveCount(0);
    await page.waitForTimeout(700);
    await expect(select, "Select, once the key map has gone, the mouse where it was").toHaveCount(0);
    expect((await standsAt(page, at)).control, "whether a control stands where the mouse rests").toBe(false);
    // A press where the mouse rests, with no move: nothing is there to take it.
    await pressAtRest(page);
    await page.waitForTimeout(500);
    expect([await select.count(), await mode.count()], "Select and its mode's Mark read, after a press at rest").toEqual([0, 0]);
    expect(await boxOf(filter), "Filter, where it stood").toEqual(stood);

    // His own leaving under the key map, of which the room itself hears nothing: the key map again, and the mouse moved under it onto the
    // list's foot, out of the place the room shows. Select is drawn now, the key map still open, since the mouse is followed over the page
    // from the sheet's coming; and where it stands is where the mouse rested.
    await page.keyboard.press("?");
    await expect(sheet, "the key map, over the page again").toBeVisible();
    await page.waitForTimeout(500);
    await expect(select, "Select, the key map open again over the mouse at rest").toHaveCount(0);
    const size = page.viewportSize();
    await page.mouse.move(room.x + room.width / 2, (size?.height ?? 900) - 40, { steps: 4 });
    await expect(select, "Select, once the mouse has left the place of the room under the key map").toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(sheet, "the key map, shut again").toHaveCount(0);
    await expect(select).toBeVisible();
    await expect(select).toHaveText("Select");
    const came = await boxOf(select);
    expect([at.x > came.x && at.x < came.x + came.width, at.y > came.y && at.y < came.y + came.height], "whether Select stands where the mouse rested: " + JSON.stringify({ at, came })).toEqual([true, true]);
    await expect(mode, "no mode of Select's is on").toHaveCount(0);
    expect([await boxOf(filter), await boxOf(roomOf(page))], "Filter and the tools' room, with Select beside it").toEqual([stood, room]);
  } finally {
    noNotice();
  }
});

// audit-62's F1, fixed 2026-12-19 (CC-219), by the auditor's probe P1: a mouse moved under a sheet from Filter to where
// Select will stand. With a pointer on Filter, Select comes and goes beside it, where the pointer is not; with one
// elsewhere in the room, nothing comes (src/core/stream/tools.ts). A pointer under a sheet is followed by the window's
// moves, and one that moved inside the room's place was kept as on the part the room last named, Filter: so a notice
// that came while the key map stood brought Select to where the mouse now rested, and after Escape a press at rest
// turned its mode on. A covered pointer that moves inside the room's place rests in the room (`ToolsRest.moved`).
//
// The fleet's questions are rows and no notice is. The mouse comes to rest on Filter; the key map is opened over it;
// under the key map the mouse moves along the tools' line to a point a little way after Filter, inside the room. A
// notice of the test's own comes by the stream: no Select is drawn while the key map stands, nor once Escape has shut
// it; no control stands at the mouse's point; and a press there with no move turns no mode on. Then the mouse moves
// onto the list's foot, and Select is drawn where the mouse had rested. (Before the fix Select was drawn under the
// open key map, stood under the mouse once it was shut, and the press at rest turned its mode on.)
test("aMouseMovedUnderTheKeyMapFromFilterToWhereSelectWillStandHasNoSelectBroughtUnderIt", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "a mouse at rest: on a phone no pointer rests, and Select comes with its notice");
  test.setTimeout(TOOLS_TEST_MS);
  const reason = "tools moved " + info.project.name + " " + String(Date.now());
  // No notice of the fleet's is a row at the open: the one that comes is this test's, by the stream.
  noNotice();
  scan();
  await listOnly(fresh, (item) => item["kind"] !== "notice" || JSON.stringify(item).includes(reason));
  try {
    const { page } = await pairIn(fresh, uniqueName("tools"));
    await openStream(page);
    const filter = filterOf(page), select = selectOf(page), mode = page.getByTestId("select-read");
    const sheet = page.locator('[data-testid="sheet"][data-sheet="keys"]');
    await expect(page.locator('[data-testid="row"][data-item]').first(), "the fleet's questions are rows").toBeVisible({ timeout: ROW_WAIT_MS });
    await expect(filter).toBeVisible();
    await expect(page.locator('[data-testid="row"][data-kind="notice"]'), "no notice is a row").toHaveCount(0);
    await expect(select, "Select is not drawn over a list with no notice").toHaveCount(0);
    // The mouse comes to rest on Filter.
    const stood = await boxOf(filter), room = await boxOf(roomOf(page));
    const onFilter = { x: stood.x + stood.width / 2, y: stood.y + stood.height / 2 }, at = { x: stood.x + stood.width + 40, y: onFilter.y };
    await page.mouse.move(onFilter.x, onFilter.y + 6);
    await page.mouse.move(onFilter.x, onFilter.y, { steps: 2 });
    expect((await standsAt(page, onFilter)).ids.includes("filter-open"), "whether the mouse rests on Filter").toBe(true);
    await page.waitForTimeout(500);
    // The key map comes over it; under the key map the mouse moves along the tools' line, to where Select will stand, inside the room's place.
    await page.keyboard.press("?");
    await expect(sheet, "the key map, over the page").toBeVisible();
    await page.waitForTimeout(500);
    await page.mouse.move(at.x, at.y, { steps: 4 });
    expect([at.x > room.x && at.x < room.x + room.width, at.y > room.y && at.y < room.y + room.height], "whether the point the mouse moved to is inside the tools' room").toEqual([true, true]);
    await page.waitForTimeout(500);
    // A notice comes while the key map stands over the mouse.
    raiseNotice(reason);
    await expect(noticeRow(page, reason)).toBeVisible({ timeout: ROW_WAIT_MS });
    await page.waitForTimeout(STANDS_MS);
    await expect(select, "Select, a notice come while the key map stands over the mouse that moved under it").toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(sheet, "the key map, shut").toHaveCount(0);
    await page.waitForTimeout(700);
    await expect(select, "Select, once the key map has gone, the mouse where it came to rest under it").toHaveCount(0);
    expect((await standsAt(page, at)).control, "whether a control stands where the mouse rests").toBe(false);
    // A press where the mouse rests, with no move: nothing is there to take it.
    await pressAtRest(page);
    await page.waitForTimeout(500);
    expect([await select.count(), await mode.count()], "Select and its mode's Mark read, after a press at rest").toEqual([0, 0]);
    expect(await boxOf(filter), "Filter, where it stood").toEqual(stood);
    // His own leaving, onto the list's foot: Select is drawn now, and where it stands is where the mouse rested.
    const size = page.viewportSize();
    await page.mouse.move(room.x + room.width / 2, (size?.height ?? 900) - 40, { steps: 4 });
    await expect(select, "Select, once the mouse has left the room by a move of his").toBeVisible();
    await expect(select).toHaveText("Select");
    const came = await boxOf(select);
    expect([at.x > came.x && at.x < came.x + came.width, at.y > came.y && at.y < came.y + came.height], "whether Select stands where the mouse rested: " + JSON.stringify({ at, came })).toEqual([true, true]);
    await expect(mode, "no mode of Select's is on").toHaveCount(0);
    expect([await boxOf(filter), await boxOf(roomOf(page))], "Filter and the tools' room, with Select beside it").toEqual([stood, room]);
  } finally {
    noNotice();
  }
});
