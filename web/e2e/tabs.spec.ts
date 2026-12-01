// Two pages of one browser (the design, 7.8; section 11, "Two pages of one
// browser"), against the fixture fleet, in both engines. All tabs of a
// browser are one device, on one key and one database, and W2 adds two
// coordinations between them to the foundation's own, which are a pairing's
// lock and the cache's epoch: the outbox, whose flush runs under the lock
// `outbox`, so that hera is sent one request for an answer that waited while
// two tabs were open; and presence, in which the device speaks with one
// voice, in front while any tab is visible, by the lock `front` and the
// channel `inbox`. And what 7.8 states as a limit, so that nobody takes it
// for a fault: every tab holds its own stream, and the list that stands
// still while it is shown (J91) is each tab's own. And two rules of an Undo beside another window's flush
// (cases 42 and 43 of the reviews' list; web/README.md, "The cases the
// reviews' fixes owe, by number"): an answer that waited and whose send by
// another window was lost on its way back may be with hera, so its Undo is
// never said done, and its DELETE goes once hera's hold is seen; and the
// Undo of an answer that no window sent is done at once, though another
// window holds the lock `outbox` for another entry's flush.
//
// Each test opens two pages of one profile, a persistent context: `page`,
// and `second` beside it, in the worker's profile; the two cases of an
// Undo, which stop the page's clock, in a profile of their own, whose clock
// is the test's from before its first page.
//
// hera is the judge of the outbox's case: its one 202 for the answer's id,
// and the pane that took the answer once. No call of the gateway returns a
// device's presence, so the presence case reads what each page reported, the
// context's reports in their order (`watch`) and each page's own beside
// them, and hera's 204 for each.
import type { Page, Route } from "@playwright/test";
import { expect, pairIn, takeLines, test as paired } from "./fixtures";
import { readEnv } from "./support/env";
import { answerMenuInThePane, declare, MENU_OPEN, openForm, paneHolds, paneText, scan, STRICT_TAKEN, times, typedIn, typedOnce } from "./support/fleet";
import { uniqueName } from "./support/gateway";
import {
  answersOf, backToTheStream, closedRowOf, goOffline, goOnline, HOLD_S, holdPointer, live, member, open, openStream, option, outbox, question,
  queuedMark, RECORDED_WAIT_MS, refreshList, ROW_WAIT_MS, rowOf, sectionOf, setVisibility, stopClock, takeCutLines, watch, WRITE_WAIT_MS,
} from "./support/page";
import { holdBack, lose } from "./support/parity";

// The browser's second tab: a new page of the worker's profile, beside
// `page`. The guard is named so that it is torn down after the page.
const test = paired.extend<{ second: Page }>({
  second: async ({ profile, guard }, use) => {
    const page = await profile.context.newPage();
    try {
      await use(page);
    } finally {
      await page.close();
    }
  },
});

// Within how long a second tab says that an answer the first one took waits.
const SECOND_TAB_MS = 5_000;
// How long both pages are watched for a second request of the one answer.
const QUIET_MS = 5_000;
// How long hera has to say a question just asked a second time: its card comes, goes and comes again within seconds,
// in the runs seen within some ten of the menu's opening.
const SECOND_WORD_MS = 12_000;

// The lock that every visible tab holds, shared (src/core/ports.ts, LOCK_FRONT).
const FRONT = "front";
// A touch report's time, in the wire's form.
const WIRE_TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;
// The two reports of CC-16: a touch while in front, and the leaving.
const TOUCHED = { foreground: true, touched_at: expect.stringMatching(WIRE_TIME) };
const LEFT = { foreground: false, touched_at: null };
// How long the pages are watched for a report that must not come: after the
// first of two tabs was hidden, and after a click inside another tab's 10 s.
const NO_REPORT_MS = 3_000;
// The second tab's click follows the first tab's by this much.
const SOON_MS = 2_000;
// The shortest time between two touch reports of the device (CC-16), and how
// far past it the click that reports again is made.
const INTERVAL_MS = 10_000;
const PAST_MS = 1_000;

// A test of two pages loads both and waits for a question of the fleet.
const TWO_PAGES_MS = 240_000;

// The strip's lines of the two cases of an Undo (C11.7): of an answer that waits in the outbox, and of an Undo
// that waits for hera's word of an answer that hera may hold.
const QUEUED = "Queued: sends when hera answers";
const OFFLINE = "Offline";
// The browser's own line in the console for an answer of 502, the same in both engines.
const BAD_GATEWAY_LINE = "Failed to load resource: the server responded with a status of 502 (Bad Gateway)";
// Every call of the client to hera, the sync and the stream among them.
const HERAS_CALLS = "**/v1/**";
// The routine poll that the case of the held flush declares for dev-prose, and what dev-prose's pane shows once it has taken its option A.
const ROUTINE_ASK = "Keep the fixture answer that another window sends?";
const KEEP_OR_NOT: readonly string[] = ["--option", "A|Keep", "--option", "B|Let go"];
const KEPT = "> Keep";

// The path of the answer call of the item `id`.
function answerPath(id: string): string {
  return "/v1/items/" + id + "/answer";
}

// What every call of a page to hera meets while that page alone is kept cut off.
function cutOff(route: Route): Promise<void> {
  return route.abort("internetdisconnected");
}

// From now on `page` alone stays cut off from hera, whatever becomes of goOffline's cut, which is its whole
// context's: a route of the page's own, which stands before the context's. So one window of a profile is offline
// while the other finds hera again. The function that is given back ends it; the page then finds hera by goOnline.
async function keepCutOff(page: Page): Promise<() => Promise<void>> {
  await page.route(HERAS_CALLS, cutOff);
  return () => page.unroute(HERAS_CALLS, cutOff);
}

// The bodies of the requests that `page` itself makes from now on by
// `method` to the path `path`, in order, null for one without a body: the
// function given back reads them. `watch` says what the whole context sent,
// and this which of its pages sent it.
function sentBy(page: Page, method: string, path: string): () => unknown[] {
  const bodies: unknown[] = [];
  page.on("request", (request) => {
    if (request.method() !== method || !URL.canParse(request.url()) || new URL(request.url()).pathname !== path) return;
    const body: unknown = request.postDataJSON();
    bodies.push(body);
  });
  return () => [...bodies];
}

// The modes in which the lock `front` is held now among the pages of the
// origin, one for each holder, as the browser of `page` says them: `shared`
// once for each tab that is in front (7.8).
function frontHolders(page: Page): Promise<string[]> {
  return page.evaluate(async (name) => ((await navigator.locks.query()).held ?? [])
    .filter((lock) => lock.name === name).map((lock) => lock.mode ?? ""), FRONT);
}

// A click in `page` that presses no control: on its freshness line. It is a touch of CC-16.
async function touch(page: Page): Promise<void> {
  await page.getByTestId("freshness").click();
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("theGatewayTakesOneRequestForAnAnswerQueuedInTwoTabs", async ({ page, second, profile, guard }) => {
  test.setTimeout(TWO_PAGES_MS);
  openForm("dev-menu");
  const seen = watch(profile.context);
  await openStream(page);
  await openStream(second);
  const mine = question(page, "dev-menu"), others = question(second, "dev-menu");
  await expect(mine).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(others).toBeVisible({ timeout: ROW_WAIT_MS });
  // The card is made twice (the gateway's own), and a row whose question hera words again is closed where it stood,
  // its new version at the list's end (J91): the row that is followed is the one that stands once that is over.
  await page.waitForTimeout(SECOND_WORD_MS);

  // Both tabs lose hera: the cut is the context's, and each page's open stream ends.
  await goOffline(page);
  await goOffline(second);
  // In the first the question is answered, and the answer waits.
  const id = await open(page, mine);
  await expect(others).toHaveAttribute("data-item", id);
  await option(page, "1").click();
  await expect.poll(() => outbox(page), "the outbox keeps the answer").toHaveLength(1);
  const [entry] = await outbox(page);
  expect(entry).toMatchObject({ kind: "answer", target: id, key: "1" });
  await backToTheStream(page);
  await expect(queuedMark(mine)).toHaveCount(1);
  // The second tab reads the one database. Its row stands where it stood (J91), every control of it off, under the
  // line that says the answer waits: it offers none.
  const waiting = closedRowOf(second, id);
  await expect(waiting, "the second tab's row of the question").toHaveAttribute("data-pending", "true", { timeout: SECOND_TAB_MS });
  await expect(waiting.getByTestId("row-closed-line")).toHaveText(QUEUED);
  await expect(waiting.locator("button:not([disabled])"), "the controls the second tab's row offers").toHaveCount(0);
  await expect(others).toHaveCount(0);
  expect(await outbox(second), "the second tab's outbox is the first's").toEqual([entry]);
  expect(seen.bodies("POST", "/answer"), "nothing is sent while hera cannot be reached").toEqual([]);

  // Both find hera again, together: one of them sends the answer, under the id it was kept by.
  await Promise.all([goOnline(page), goOnline(second)]);
  await expect.poll(() => seen.responses("POST", "/v1/items/" + id + "/answer").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  expect(seen.bodies("POST", "/answer")).toEqual([
    expect.objectContaining({ answer_id: member(entry, "id"), choice: "1", given_at: member(entry, "given_at"), outbox: true }),
  ]);
  // Neither page offers the question any more, and neither keeps the answer: in each the row is closed where it
  // stood, and waits for nothing. The first tab drew its row anew, marked `queued`, when John came back to the
  // list: where that mark went before hera's word of the answer came, the row is closed as changed, and the
  // question's row stood at the list's end for that moment, which is closed there in its turn.
  await expect(mine).toHaveCount(0, { timeout: RECORDED_WAIT_MS });
  await expect(others).toHaveCount(0, { timeout: RECORDED_WAIT_MS });
  for (const tab of [page, second]) {
    await expect(closedRowOf(tab, id).last()).toBeVisible();
    await expect(tab.locator('[data-testid="row-closed"][data-closed="' + id + '"][data-pending="true"]'), "the rows of the question that wait still")
      .toHaveCount(0, { timeout: RECORDED_WAIT_MS });
  }
  await expect(waiting, "the second tab's row, the one it ever drew of the question").toHaveCount(1);
  await expect.poll(() => outbox(page), "the outbox once the answer has gone").toEqual([]);
  // The pane took the answer once: its menu is answered, and nothing was typed after it.
  await paneHolds("dev-menu", STRICT_TAKEN);
  await page.waitForTimeout(QUIET_MS);
  const pane = paneText("dev-menu");
  expect(times(pane, STRICT_TAKEN)).toBe(1);
  expect(pane, "nothing was typed into the session after its answer").not.toMatch(/^> /m);
  expect(seen.bodies("POST", "/answer"), "hera was sent one request for the answer").toHaveLength(1);
  takeCutLines(guard);
});

test("theDeviceIsInFrontWhileAnyTabIsVisible", async ({ page, second, profile }) => {
  const seen = watch(profile.context);
  const reports = (): unknown[] => seen.bodies("POST", "/v1/presence");
  const mine = sentBy(page, "POST", "/v1/presence"), others = sentBy(second, "POST", "/v1/presence");
  await openStream(page);
  await openStream(second);
  await expect.poll(() => frontHolders(page), "both tabs are in front").toEqual(["shared", "shared"]);
  expect(reports(), "a tab that was only loaded reports nothing").toEqual([]);

  // A click in the first: one report, the first's.
  await touch(page);
  await expect.poll(reports, "the report of the first tab's click").toEqual([TOUCHED]);
  expect(mine()).toHaveLength(1);

  // The first is hidden, and the second is still in front: the device has not left, and nothing is reported.
  await setVisibility(page, "hidden");
  await expect.poll(() => frontHolders(second), "the second tab alone is in front").toEqual(["shared"]);
  await page.waitForTimeout(NO_REPORT_MS);
  expect(reports(), "no report while a tab is visible").toHaveLength(1);

  // The second is hidden too: no tab is visible, and the tab that hid last says so, once.
  await setVisibility(second, "hidden");
  await expect.poll(reports, "the report of the device's leaving").toEqual([TOUCHED, LEFT]);
  await second.waitForTimeout(NO_REPORT_MS);
  expect(reports(), "the leaving is reported once").toHaveLength(2);
  expect(others(), "the leaving is the second tab's report").toEqual([LEFT]);
  expect(mine(), "the first tab reported its click and nothing since").toHaveLength(1);
  expect(await frontHolders(page), "no tab is in front").toEqual([]);

  // Both are shown again. A click in the first, and one in the second 2 s later: one report, not two.
  await setVisibility(page, "visible");
  await setVisibility(second, "visible");
  await live(page);
  await live(second);
  await expect.poll(() => frontHolders(page), "both tabs are in front again").toEqual(["shared", "shared"]);
  await touch(page);
  await expect.poll(reports, "the report of the first tab's click, back in front").toEqual([TOUCHED, LEFT, TOUCHED]);
  const reportedAt = Date.parse(String(member(reports()[2], "touched_at")));
  await second.waitForTimeout(SOON_MS);
  await touch(second);
  await second.waitForTimeout(NO_REPORT_MS);
  expect(reports(), "a click in the second tab inside the first tab's 10 s reports nothing").toHaveLength(3);
  expect(mine()).toHaveLength(2);
  expect(others()).toEqual([LEFT]);

  // 10 s after that report a click in the second reports again.
  await second.waitForTimeout(Math.max(0, reportedAt + INTERVAL_MS + PAST_MS - Date.now()));
  await touch(second);
  await expect.poll(reports, "the report of the second tab's click, 10 s on").toEqual([TOUCHED, LEFT, TOUCHED, TOUCHED]);
  expect(others()).toEqual([LEFT, TOUCHED]);
  expect(mine()).toHaveLength(2);
  expect(Date.parse(String(member(reports()[3], "touched_at"))) - reportedAt, "the two touch reports are 10 s apart or more").toBeGreaterThanOrEqual(INTERVAL_MS);
  // hera took every report.
  await expect.poll(() => seen.responses("POST", "/v1/presence").map((answer) => answer.status), "hera's answer to each report").toEqual([204, 204, 204, 204]);
});

test("eachTabHasItsOwnStreamAndItsOwnList", async ({ page, second }, info) => {
  test.setTimeout(TWO_PAGES_MS);
  // With dev-menu's question answered, the stream holds no card of it.
  await answerMenuInThePane();
  const mine = sentBy(page, "GET", "/v1/stream"), others = sentBy(second, "GET", "/v1/stream");
  await openStream(page);
  await openStream(second);
  // Both are live at once, each on a stream that it opened itself.
  await expect(page.getByTestId("freshness")).toHaveAttribute("data-state", "live");
  await expect(second.getByTestId("freshness")).toHaveAttribute("data-state", "live");
  expect(mine().length, "the streams that the first tab opened").toBeGreaterThanOrEqual(1);
  expect(others().length, "the streams that the second tab opened").toBeGreaterThanOrEqual(1);

  const first = question(page, "dev-menu"), other = question(second, "dev-menu");
  await expect(first).toHaveCount(0, { timeout: ROW_WAIT_MS });
  await expect(other).toHaveCount(0, { timeout: ROW_WAIT_MS });
  // A pointer comes down in the first tab and stays down. Since J91 no tab holds an arrival back: the question
  // comes at the end of each tab's list, under NEW, pointer or none, and neither tab draws a pill.
  const lift = await holdPointer(page, page.locator('[data-testid^="section-"]').first(), info.project.name.endsWith("-phone"));
  try {
    openForm("dev-menu");
    await expect(other).toBeVisible({ timeout: ROW_WAIT_MS });
    await expect(first).toBeVisible({ timeout: ROW_WAIT_MS });
    for (const tab of [page, second]) {
      expect(await sectionOf(question(tab, "dev-menu")), "the section the arrival stands in").toBe("new");
      await expect(tab.getByTestId("pill")).toHaveCount(0);
      await expect(tab.getByTestId("stream")).not.toHaveAttribute("data-holding");
    }
  } finally {
    await lift();
  }
  // The card is made twice (the gateway's own), so the row that is followed is the one that stands once that is over.
  await page.waitForTimeout(SECOND_WORD_MS);
  await expect(first).toHaveAttribute("data-item", (await other.getAttribute("data-item")) ?? "");
  // The list is each tab's own: the first tab's Refresh sorts the first tab's list, and the second's stands as it stood.
  await refreshList(page);
  expect(await sectionOf(first), "the question's section in the tab that was refreshed").toBe("questions");
  expect(await sectionOf(other), "the question's section in the tab that was not").toBe("new");
});

// Case 42 of the reviews' list (the design, 7.5 and 7.8; `take` of src/core/store/outbox.ts, `undo` and
// `#mayBeHeld` of src/core/item/answerFlow.ts; the parity pass's Task 12). An answer is given in the first window
// while hera cannot be reached, and waits; the page's clock stands from before the tap, so that the strip offers
// its Undo for as long as the test says. The first window stays cut off (keepCutOff) while the second finds hera
// again, whose flush sends the answer. That send is lost at the proxy: hera is handed the request and takes it,
// by a route of this test's own that passes each such POST on to hera and keeps what hera said, and the page is
// answered by Task 10's `lose`, a 502 with a proxy's page and no code of hera's. `lose` alone would hand hera
// nothing, and no hold would ever be seen. So the entry is kept, marked as one a send of which was tried, and hera
// holds the answer. Undo in the first window then takes the entry out and is never said done: the strip reads
// `Offline`, the line of an Undo that waits for hera's word, no DELETE is asked for a hold that the window does not
// know, and from 700, where the list stands beside the item, the question's row is away, its answer on its way.
// Once the first window finds hera, its sync names the hold and the DELETE goes, once, which hera answers
// `cancelled`: the question is back in both windows, and its menu stands open in its pane as it stood.
test("anAnswerWhoseSendTheOtherWindowLostIsNeverCalledUndone", async ({ fresh, guard }, info) => {
  test.setTimeout(TWO_PAGES_MS);
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  const { page } = await pairIn(fresh, uniqueName("lost"));
  const second = await fresh.newPage();
  const seen = watch(fresh);
  openForm("dev-menu");
  await openStream(page, HOLD_S);
  await openStream(second);
  const mine = question(page, "dev-menu"), others = question(second, "dev-menu");
  await expect(mine).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(others).toBeVisible({ timeout: ROW_WAIT_MS });
  // The question as hera serves it once its menu is read whole: a version that the page was cut off with before
  // then would need the pane, and take no answer.
  await expect(answersOf(mine), "the row of a routine question offers its answers").not.toHaveCount(0);

  // Both windows lose hera, and the first stays cut off by a cut of its own.
  await goOffline(page);
  await goOffline(second);
  const id = await open(page, mine);
  const letBack = await keepCutOff(page);
  const strip = page.getByTestId("strip-line"), undo = page.getByTestId("strip-undo");
  await expect(option(page, "1")).toBeEnabled();

  // The page's clock stands from here on. The answer is given in the first window, and waits: no send of it was tried.
  await stopClock(page);
  await option(page, "1").click();
  await expect(strip).toHaveText(QUEUED);
  await expect(undo).toBeVisible();
  await expect.poll(() => outbox(page), "the outbox keeps the answer").toHaveLength(1);
  const [entry] = await outbox(page);
  expect(entry).toMatchObject({ kind: "answer", target: id, key: "1", hold_ms: HOLD_S * 1000 });
  expect(member(entry, "tried"), "no send of the answer was tried").toBeUndefined();
  const answerId = member(entry, "id");

  // What hera said to each POST of the answer that the proxy lost the answer of.
  const heras: { status: number; json: unknown }[] = [];
  const handedToHera = async (route: Route): Promise<void> => {
    if (route.request().method() === "POST") {
      const answer = await route.fetch();
      heras.push({ status: answer.status(), json: await answer.json().catch((): unknown => null) });
    }
    await route.fallback();
  };
  const theAnswers = (url: URL): boolean => url.pathname === answerPath(id);
  const lostStatuses = (): number[] => seen.responses("POST", answerPath(id)).map((answer) => answer.status);
  // `lose` first, and the route that hands hera the request after it: a context's routes run the last one first.
  const found = await lose(second, "POST", "/answer");
  await fresh.route(theAnswers, handedToHera);
  let hold = "";
  try {
    // The second window finds hera again, and its flush sends the answer: hera takes it, and the proxy loses hera's word.
    await goOnline(second);
    await expect.poll(() => lostStatuses().length, { message: "the second window's send of the answer, lost at the proxy", timeout: WRITE_WAIT_MS }).toBeGreaterThan(0);
    expect(heras[0], "hera took the answer that the proxy lost the answer of").toEqual({
      status: 202, json: expect.objectContaining({ hold_id: expect.any(String), answer_id: answerId }),
    });
    hold = String(member(heras[0]?.json, "hold_id"));
    // The entry is kept, with the mark of a send tried.
    expect(await outbox(page), "the outbox after the lost send").toEqual([expect.objectContaining({ id: answerId, target: id, tried: true })]);

    // Undo in the first window, whose strip offers it still: it is never said done. The entry leaves the outbox,
    // the strip reads the line of an Undo that waits for hera's word, and no DELETE is asked blind.
    await undo.click();
    await expect(strip, "the strip after the Undo of an answer that hera may hold").toHaveText(OFFLINE);
    expect(seen.paths("DELETE"), "no DELETE before the hold is seen").toEqual([]);
    if (!info.project.name.endsWith("-phone")) await expect(mine, "the question's row is away: its answer is on its way, and not undone").toHaveCount(0);

    // The first window finds hera: its sync names the hold, and the DELETE goes, which hera takes inside the hold.
    await page.clock.resume();
    await letBack();
    await goOnline(page);
    await expect.poll(() => seen.responses("DELETE", "/v1/holds/" + hold), { message: "the DELETE of the hold that hera named", timeout: WRITE_WAIT_MS })
      .toEqual([{ status: 200, json: expect.objectContaining({ state: "cancelled", target: id }) }]);
  } finally {
    await fresh.unroute(theAnswers, handedToHera);
    await found();
  }

  // The answer was undone on hera: the question is back in both windows, nothing waits, and nothing was typed for it.
  await expect.poll(() => outbox(page), "the outbox after the Undo").toEqual([]);
  await backToTheStream(page);
  await expect(mine).toBeVisible({ timeout: RECORDED_WAIT_MS });
  await expect(others).toBeVisible({ timeout: RECORDED_WAIT_MS });
  await expect(queuedMark(mine)).toHaveCount(0);
  await expect(answersOf(mine)).not.toHaveCount(0);
  await page.waitForTimeout(HOLD_S * 1000);
  expect(paneText("dev-menu"), "dev-menu's menu stands open: the answer was never applied").toContain(MENU_OPEN);
  expect(seen.paths("DELETE"), "one DELETE, of the hold that hera named").toEqual(["/v1/holds/" + hold]);
  // Every send of the answer was lost at the proxy, and hera read each after the first as the first again.
  expect(new Set(lostStatuses()), "what the page was answered for each send of the answer").toEqual(new Set([502]));
  expect(heras.slice(1).filter((answer) => answer.status !== 202 || member(answer.json, "hold_id") !== hold), "hera's answers to the later sends").toEqual([]);
  expect(takeLines(guard, BAD_GATEWAY_LINE), "the browser's lines for the answers lost at the proxy").toBe(lostStatuses().length);
  takeCutLines(guard);
});

// Case 43 of the reviews' list (the design, 7.5; `undo` of src/core/item/answerFlow.ts: an Undo decides at the tap,
// in the one transaction that takes the entry out, and waits for no lock). Two questions stand, dev-menu's and a
// routine poll that the test declares for dev-prose. The first window, cut off, answers the poll, which waits; it
// stays cut off (keepCutOff) while the second finds hera again, whose flush sends the poll's answer under the lock
// `outbox`, its POST held back on its way to hera. While that flush is held the first window answers dev-menu's
// question, which waits, and undoes it at once, under the page's stopped clock: the entry is out of the outbox
// while the other's POST is still held, the strip is clear, and no request was made for it. The held POST is then
// let go, and dev-prose takes the poll's answer once; the first window finds hera, and still nothing is asked for
// dev-menu's answer, no POST and no DELETE: its row offers its answers again, and its menu stands open in its pane.
test("anUndoOfAQueuedAnswerIsUndoneAtOnceWhileAnotherEntrysFlushIsHeld", async ({ fresh, guard }) => {
  test.setTimeout(TWO_PAGES_MS);
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  const { page } = await pairIn(fresh, uniqueName("held"));
  const second = await fresh.newPage();
  const seen = watch(fresh);
  openForm("dev-menu");
  const typed = typedIn("dev-prose");
  const asked = "ask:" + declare("dev-prose", ["--ask", ROUTINE_ASK, ...KEEP_OR_NOT, "--blocking"]);
  scan();
  await openStream(page, 0);
  await openStream(second);
  const menu = question(page, "dev-menu"), poll = rowOf(page, asked);
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(poll).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(rowOf(second, asked)).toBeVisible({ timeout: ROW_WAIT_MS });
  // Each question as hera serves it once it is read whole: a version that the page was cut off with before then
  // would need the pane, and take no answer.
  await expect(answersOf(menu), "the row of a routine question offers its answers").not.toHaveCount(0);
  await expect(answersOf(poll), "the row of a routine poll offers its answers").not.toHaveCount(0);

  // Both windows lose hera. In the first the poll is answered, and its answer waits.
  await goOffline(page);
  await goOffline(second);
  await open(page, poll);
  await option(page, "A").click();
  await expect.poll(() => outbox(page), "the outbox keeps the poll's answer").toHaveLength(1);
  const pollsAnswer = member((await outbox(page))[0], "id");
  await backToTheStream(page);
  const menuId = await open(page, menu);
  const strip = page.getByTestId("strip-line"), undo = page.getByTestId("strip-undo");
  await expect(strip, "the strip of the poll's answer has had its time").toHaveCount(0);

  // The first window stays cut off; the second finds hera, and its flush's POST of the poll's answer is held back.
  const letBack = await keepCutOff(page);
  const held = await holdBack(second, "POST", "/answer");
  try {
    await goOnline(second);
    await held.asked;
    await expect.poll(() => outbox(page), "the entry that the second window is sending, marked as tried").toEqual([expect.objectContaining({ id: pollsAnswer, tried: true })]);

    // dev-menu's question is answered in the first window, and undone at once, the page's clock standing.
    await expect(option(page, "1")).toBeEnabled();
    await stopClock(page);
    await option(page, "1").click();
    await expect(strip).toHaveText(QUEUED);
    await expect.poll(() => outbox(page), "the outbox keeps dev-menu's answer beside the poll's").toHaveLength(2);
    await undo.click();
    // Undone at once: its entry is out of the outbox while the other entry's POST is still held, and the strip is clear.
    await expect.poll(() => outbox(page), "the outbox after the Undo, the other entry's flush still held").toEqual([expect.objectContaining({ id: pollsAnswer })]);
    await expect(strip, "the strip of an answer that was undone").toHaveCount(0);
    expect(seen.responses("POST", "/answer"), "the held POST has no answer yet").toEqual([]);
    expect(seen.bodies("POST", answerPath(menuId)), "no POST was made for the answer that was undone").toEqual([]);
    expect(seen.paths("DELETE"), "and no DELETE").toEqual([]);
    await page.clock.resume();
  } finally {
    await held.release();
  }

  // The held POST goes on: hera takes the poll's answer, and its session is typed it once.
  await expect.poll(() => seen.responses("POST", answerPath(asked)).map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  await typedOnce("dev-prose", typed, KEPT);
  // The first window finds hera, and nothing is asked for dev-menu's answer: its row offers its answers again.
  await letBack();
  await goOnline(page);
  await backToTheStream(page);
  await expect(queuedMark(menu)).toHaveCount(0);
  await expect(answersOf(menu)).not.toHaveCount(0);
  await expect.poll(() => outbox(page), "the outbox once the poll's answer has gone").toEqual([]);
  await page.waitForTimeout(QUIET_MS);
  expect(seen.bodies("POST", "/answer"), "one POST over the whole test, the poll's").toEqual([expect.objectContaining({ answer_id: pollsAnswer, choice: "A", outbox: true })]);
  expect(seen.paths("DELETE"), "no DELETE over the whole test").toEqual([]);
  expect(paneText("dev-menu")).toContain(MENU_OPEN);
  takeCutLines(guard);
});
