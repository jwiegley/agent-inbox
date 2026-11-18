// Two pages of one browser (the design, 7.8; section 11, "Two pages of one
// browser"), against the fixture fleet, in both engines. All tabs of a
// browser are one device, on one key and one database, and W2 adds two
// coordinations between them to the foundation's own, which are a pairing's
// lock and the cache's epoch: the outbox, whose flush runs under the lock
// `outbox`, so that hera is sent one request for an answer that waited while
// two tabs were open; and presence, in which the device speaks with one
// voice, in front while any tab is visible, by the lock `front` and the
// channel `inbox`. And what 7.8 states as a limit, so that nobody takes it
// for a fault: every tab holds its own stream, and the holding of arrivals
// is each tab's own.
//
// Each test opens two pages in the worker's profile, a persistent context:
// `page`, and `second` beside it.
//
// hera is the judge of the outbox's case: its one 202 for the answer's id,
// and the pane that took the answer once. No call of the gateway returns a
// device's presence, so the presence case reads what each page reported, the
// context's reports in their order (`watch`) and each page's own beside
// them, and hera's 204 for each.
import type { Locator, Page } from "@playwright/test";
import { expect, test as paired } from "./fixtures";
import { readEnv } from "./support/env";
import { MENU_OPEN, openForm, paneKeys, paneText, scan } from "./support/fleet";
import {
  dump, goOffline, goOnline, live, member, open, openStream, question, RECORDED_WAIT_MS, ROW_WAIT_MS, setVisibility, takeCutLines, watch,
  WRITE_WAIT_MS,
} from "./support/page";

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

// What dev-menu's pane says once its menu has taken option 1.
const STRICT_TAKEN = "Using Strict (Recommended) for the evaluation.";
// Within how long a second tab says that an answer the first one took waits.
const SECOND_TAB_MS = 5_000;
// How long both pages are watched for a second request of the one answer.
const QUIET_MS = 5_000;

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

// How often `text` stands in `whole`.
function times(whole: string, text: string): number {
  return whole.split(text).length - 1;
}

// The option of the key `key` on the item's screen.
function option(page: Page, key: string): Locator {
  return page.getByTestId("option").and(page.locator('[data-key="' + key + '"]'));
}

// The mark `queued` of a row, and the answers that the row itself offers.
function queuedMark(row: Locator): Locator {
  return row.getByTestId("row-mark").filter({ hasText: /^queued$/ });
}
function answersOf(row: Locator): Locator {
  return row.locator('[data-testid="row-action"][data-action^="answer:"]');
}

// The records of the store `outbox` of the page's database, each as the page kept it.
async function outbox(page: Page): Promise<unknown[]> {
  const kept: unknown = JSON.parse(await dump(page));
  const records = member(member(kept, "stores"), "outbox");
  if (!Array.isArray(records)) throw new Error("the dump names no store outbox");
  return records.map((record: unknown) => member(record, "value"));
}

// From an item's screen back to the stream: the screen's own way back.
async function backToTheStream(page: Page): Promise<void> {
  await page.getByTestId("item-back").click();
  await expect(page.getByTestId("item")).toHaveCount(0);
  await expect(page.getByTestId("stream")).toBeVisible();
}

// dev-menu's question answered, in its pane, where it still stands; and the pass that takes its card out of the stream.
async function answerMenuInThePane(): Promise<void> {
  if (paneText("dev-menu").includes(MENU_OPEN)) paneKeys("dev-menu", ["Enter"]);
  await expect.poll(() => paneText("dev-menu"), "dev-menu's pane has left its menu").not.toContain(MENU_OPEN);
  scan();
}

// A pointer down at the middle of `on` and held there: the mouse in the
// desktop projects, and a touch, as dispatched pointer events, in the phone
// projects. The function given back lifts it, away from any control, so that
// the lift presses nothing.
async function holdPointer(page: Page, on: Locator, touch: boolean): Promise<() => Promise<void>> {
  const box = await on.boundingBox();
  if (box === null) throw new Error("what the pointer comes down on is not drawn");
  const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
  if (touch) {
    const finger = { pointerId: 33, pointerType: "touch", isPrimary: true, ...at };
    await on.dispatchEvent("pointerdown", finger);
    return () => page.getByTestId("stream").dispatchEvent("pointerup", finger);
  }
  await page.mouse.move(at.clientX, at.clientY);
  await page.mouse.down();
  return async () => {
    await page.mouse.move(2, 2);
    await page.mouse.up();
  };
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
  // The second tab reads the one database: its row says that the answer waits, and offers none.
  await expect(queuedMark(others), "the second tab's row of the question").toHaveCount(1, { timeout: SECOND_TAB_MS });
  await expect(answersOf(others)).toHaveCount(0);
  expect(await outbox(second), "the second tab's outbox is the first's").toEqual([entry]);
  expect(seen.bodies("POST", "/answer"), "nothing is sent while hera cannot be reached").toEqual([]);

  // Both find hera again, together: one of them sends the answer, under the id it was kept by.
  await Promise.all([goOnline(page), goOnline(second)]);
  await expect.poll(() => seen.responses("POST", "/v1/items/" + id + "/answer").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  expect(seen.bodies("POST", "/answer")).toEqual([
    expect.objectContaining({ answer_id: member(entry, "id"), choice: "1", given_at: member(entry, "given_at"), outbox: true }),
  ]);
  // Both pages lose the row, and neither keeps the answer.
  await expect(mine).toHaveCount(0, { timeout: RECORDED_WAIT_MS });
  await expect(others).toHaveCount(0, { timeout: RECORDED_WAIT_MS });
  await expect.poll(() => outbox(page), "the outbox once the answer has gone").toEqual([]);
  // The pane took the answer once: its menu is answered, and nothing was typed after it.
  await expect.poll(() => paneText("dev-menu"), { message: "dev-menu's pane holds its answer", timeout: RECORDED_WAIT_MS }).toContain(STRICT_TAKEN);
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

test("eachTabHasItsOwnStreamAndItsOwnHolding", async ({ page, second }, info) => {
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

  const held = question(page, "dev-menu"), shown = question(second, "dev-menu"), pill = page.getByTestId("pill");
  await expect(held).toHaveCount(0, { timeout: ROW_WAIT_MS });
  await expect(shown).toHaveCount(0, { timeout: ROW_WAIT_MS });
  // A pointer comes down in the first tab and stays down: that tab holds its arrivals, and the other does not.
  const lift = await holdPointer(page, page.getByTestId("run-blocking").or(page.getByTestId("run-rest")).first(), info.project.name.endsWith("-phone"));
  await expect(page.getByTestId("stream")).toHaveAttribute("data-holding", "true");
  await expect(second.getByTestId("stream")).not.toHaveAttribute("data-holding");
  openForm("dev-menu");
  // The second shows the new row at once; the first keeps it behind its pill.
  await expect(shown).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(second.getByTestId("pill")).toHaveCount(0);
  await expect(pill).toHaveText("1 new blocking \u2191", { timeout: ROW_WAIT_MS });
  await expect(held).toHaveCount(0);
  await lift();
  await expect(held).toBeVisible();
  await expect(pill).toHaveCount(0);
  await expect(held).toHaveAttribute("data-item", (await shown.getAttribute("data-item")) ?? "");
});
