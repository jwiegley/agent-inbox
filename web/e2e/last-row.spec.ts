// The pane after the answer to the Inbox's last row (J206, John's word of
// 2026-12-09: "when I answer a question in the main pane on the far right,
// it makes me wait until the message has been sent before it moves on to
// the next item. ... I never want to be held waiting while transmission is
// going on ... If it doesn't succeed, then it can return back to the inbox
// as something I need to review."). Beside the list, where his answer ends
// the pass on the last row the list shows, the pane is the stream's at that
// press (src/ui/App.tsx): until then it stood empty on the item's route
// under the strip's line, through the hold and the delivery, and for good
// where a new row came to the list meanwhile.
//
// Each case has an Inbox of its own (support/glancePage.ts, `ownList`): a
// device of the test's own lists only the polls the case declares for
// dev-prose, each a routine poll of two options whose A is `Keep`, which
// hera types into dev-prose's pane. The page is read at every animation
// frame from before his press (`watchPane`): the route, whether an item's
// screen is drawn and of which item, whether the fleet's summary stands,
// the rows of the list and the strip's line; and the moment of the press.
//
// What is held:
// - the only question the list shows, answered on its screen: the route is
//   the stream's well inside a second of the press, and stays; the strip
//   says the answer with its Undo; hera records it after. In one column the
//   list comes at the press, as it did;
// - beside a list that reads clear from that press, the fleet's summary
//   stands in the pane at once, and stays when a new question comes to the
//   list once the answer is recorded (J201): its row stands in the list,
//   and nothing opens by itself;
// - a new question that comes while the answer is still on its way: no
//   frame draws an item's screen, empty or not, and its row is in the list;
// - hera refuses that last answer: the strip says so with her line, the
//   item is a row of the list again, and the pane stays the stream's;
// - his Undo inside the hold: the item is a row of the list again, nothing
//   was typed, and the pane stays the stream's (until J206 the screen came
//   back to the item, S6.6; that it no longer does is known and accepted).
//
// - and, of the tab itself (J228): the icon's link names the page's own
//   drawing of the count while the one question is listed, and the page's
//   own icon again at the press that empties the list.
//
// A case that leaves a poll of its own open answers it before it ends, so
// that dev-prose asks nothing of a later case.
import type { BrowserContext, Page } from "@playwright/test";
import { expect, LIVE_WAIT_MS, measured, pairIn, takeLines, test } from "./fixtures";
import { answered, declaredPoll, KEEP, keepRecorded, PROSE } from "./support/appPage";
import { CONFLICT_LINE } from "./support/digest";
import { readEnv } from "./support/env";
import { typedIn } from "./support/fleet";
import { uniqueName } from "./support/gateway";
import { glanceOf, ownList } from "./support/glancePage";
import { HAND_MS, HOLD_S, LIST_SETTLE_MS, listedIds, open, openStream, option, ROW_WAIT_MS, rowOf, takeSelectReports, waitedOut } from "./support/page";
import { holdBack, refuse } from "./support/parity";

// The strip's line of the answer in its hold.
const ANSWERED = "Answered " + KEEP + " \u00B7 " + PROSE;
// How soon after his press the pane is the stream's: "at once" to a hand, a fifth of the hold and far under the six seconds it took, on a
// machine that runs other work beside the test. What was measured is noted with each case.
const AT_ONCE_MS = 1_000;
// For how long a pane is read on after what was awaited has come.
const AFTER_MS = 3_000;
// A case: the pairing, the polls read, the hold and the delivery.
const CASE_MS = 240_000;
// hera's refusal that a case stands in for his answer: an item that changed under it (C0.6), as her door words it.
const REFUSED = { status: 409, code: "item_changed", reason: "Item changed: look again." };

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

// One reading of the page: when; the route's path; the item whose screen is drawn, the empty word for a screen that shows none, null where no
// item's screen is drawn; whether the fleet's summary stands; the items of the list's rows; and the strip's line.
interface PaneFrame { t: number; path: string; item: string | null; glance: boolean; rows: string[]; strip: string | null }
// What a watch kept: each frame that read otherwise than the one before, and when the first press after its beginning was made.
interface Watched { frames: PaneFrame[]; pressed: number | null }

const KEPT = "__lastRow";

// In the page: from the next animation frame on, each reading that differs from the one before is kept, and the moment of the first click.
function begin(name: string): void {
  const kept: Watched = { frames: [], pressed: null };
  Reflect.set(window, name, kept);
  const since = performance.now();
  let last = "";
  document.addEventListener("click", () => {
    if (kept.pressed === null) kept.pressed = Math.round(performance.now() - since);
  }, true);
  const read = (): void => {
    if (Reflect.get(window, name) !== kept) return;
    const item = document.querySelector('[data-testid="item"]');
    const frame = { path: location.pathname, item: item === null ? null : item.getAttribute("data-item") ?? "", glance: document.querySelector('[data-testid="fleet-glance"]') !== null,
      rows: [...document.querySelectorAll('[data-testid="stream"] [data-testid="row"][data-item]')].map((row) => row.getAttribute("data-item") ?? ""),
      strip: document.querySelector('[data-testid="strip-line"]')?.textContent ?? null };
    const now = JSON.stringify(frame);
    if (now !== last) {
      kept.frames.push({ t: Math.round(performance.now() - since), ...frame });
      last = now;
    }
    requestAnimationFrame(read);
  };
  requestAnimationFrame(read);
}

// The watch begins on `page`; the function given back says what it has kept so far.
async function watchPane(page: Page): Promise<() => Promise<Watched>> {
  await page.evaluate(begin, KEPT);
  await page.evaluate(() => new Promise<void>((done) => { requestAnimationFrame(() => requestAnimationFrame(() => done())); }));
  return () => page.evaluate((name) => JSON.parse(JSON.stringify(Reflect.get(window, name))) as Watched, KEPT);
}

// Of what a watch kept: the pane was the stream's within AT_ONCE_MS of his press, and from then on no frame is on another route or draws an
// item's screen, empty or of any item. How long after the press the stream's route first stood is given back.
function paneWentToTheStream(seen: Watched, what: string): number {
  const pressed = seen.pressed;
  if (pressed === null) throw new Error(what + ": the watch heard no press");
  const first = seen.frames.find((frame) => frame.t >= pressed && frame.path === "/stream" && frame.item === null);
  expect(first, what + ": a frame after the press is the stream's, with no item's screen").toBeDefined();
  const took = (first?.t ?? 0) - pressed;
  expect(took, what + ": from his press to the stream's route, in ms").toBeLessThanOrEqual(AT_ONCE_MS);
  expect(seen.frames.filter((frame) => frame.t > (first?.t ?? 0) && (frame.path !== "/stream" || frame.item !== null)).map((frame) => [frame.t - pressed, frame.path, frame.item]),
    what + ": no frame after it is on an item's route or draws an item's screen").toEqual([]);
  return took;
}

// A device of the test's own, paired in `fresh`, at the stream with the hold at HOLD_S, whose Inbox lists only the polls whose question begins
// with `mine`, and dev-prose's chat where `chat`.
async function ownInbox(fresh: BrowserContext, mine: string, chat: boolean = false): Promise<Page> {
  await ownList(fresh, mine, chat ? [PROSE] : []);
  const { page } = await pairIn(fresh, uniqueName("last"));
  await openStream(page, HOLD_S);
  return page;
}

// A question of the case's own, declared and listed, opened on its screen with its answers his to press: its id.
async function onlyQuestionOpened(page: Page, ask: string): Promise<string> {
  const id = declaredPoll(ask);
  await expect(rowOf(page, id)).toBeVisible({ timeout: ROW_WAIT_MS });
  await open(page, rowOf(page, id));
  await expect(option(page, "A")).toBeEnabled({ timeout: ROW_WAIT_MS });
  await page.waitForTimeout(HAND_MS);
  return id;
}

const mineOf = (what: string): string => "Keep the last row's " + what + " of " + test.info().project.name + " at " + String(Date.now());

test("theOnlyQuestionTheListShowsAnsweredOnItsScreenGivesThePaneToTheStreamAtThePress", async ({ fresh, guard, browserName }, info) => {
  test.setTimeout(CASE_MS);
  const mine = mineOf("only question");
  const page = await ownInbox(fresh, mine, true);
  const typed = typedIn(PROSE);
  const id = declaredPoll(mine + ", the one question?");
  await expect(rowOf(page, id)).toBeVisible({ timeout: ROW_WAIT_MS });
  // The list held to its polls, its filter's bar standing: whatever chat stands in it, the pass walks the one question. (An Inbox of the case's
  // own has no yes/no for the filter to name, so the filter is set here and not by `onlyQuestions`.)
  await page.getByTestId("filter-open").click();
  await page.locator('[data-testid="filter-kind"][data-kind="poll"]').check();
  await page.getByTestId("filter-done").click();
  await expect(page.getByTestId("filter-bar")).toBeVisible();
  expect(await listedIds(page), "the list shows the one question").toEqual([id]);
  await open(page, rowOf(page, id));
  await expect(option(page, "A")).toBeEnabled({ timeout: ROW_WAIT_MS });
  await page.waitForTimeout(HAND_MS);
  const seen = await watchPane(page);
  await option(page, "A").click();
  // At the press: the stream's route, no item's screen, and the strip of his answer with its Undo.
  await expect(page).toHaveURL(/\/stream$/);
  await expect(page.getByTestId("item")).toHaveCount(0);
  await expect(page.getByTestId("strip-line")).toHaveText(ANSWERED);
  await expect(page.getByTestId("strip-undo")).toBeVisible();
  // And it is recorded after: the hold and the delivery kept him from nothing.
  await keepRecorded(page, typed);
  await page.waitForTimeout(AFTER_MS);
  const took = paneWentToTheStream(await seen(), "the only question");
  measured((info.project.name.endsWith("-phone") ? "one column" : "beside the list") + ": the stream's route stood " + String(took) + " ms after the press that answered the only question; the hold is "
    + String(HOLD_S) + " s");
  // The filter's panel was drawn once: WebKit's reports of its selects are the engine's own, and are taken (support/page.ts).
  await takeSelectReports(guard, browserName, 1);
});

test("besideAListThatReadsClearTheSummaryStandsAtThePressAndStaysWhenAQuestionComes", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a pane beside the list");
  test.setTimeout(CASE_MS);
  const mine = mineOf("summary");
  const page = await ownInbox(fresh, mine);
  await expect(page.getByTestId("stream-clear")).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(glanceOf(page)).toBeVisible({ timeout: LIVE_WAIT_MS });
  const typed = typedIn(PROSE);
  await onlyQuestionOpened(page, mine + ", the one row?");
  await expect(glanceOf(page), "no summary while an item's screen has the pane").toHaveCount(0);
  const seen = await watchPane(page);
  await option(page, "A").click();
  await expect(page.getByTestId("stream-clear")).toBeVisible();
  await expect(glanceOf(page), "the summary, in the pane his answer left").toBeVisible();
  await expect(page.getByTestId("strip-undo")).toBeVisible();
  await keepRecorded(page, typed);
  // A new question comes to the list a moment later: its row stands there, the summary stays, and nothing opens by itself.
  const later = declaredPoll(mine + ", a question that came after?");
  await expect(rowOf(page, later)).toBeVisible({ timeout: ROW_WAIT_MS });
  await page.waitForTimeout(AFTER_MS);
  const kept = await seen();
  const took = paneWentToTheStream(kept, "the last row of a list that reads clear");
  const pressed = kept.pressed ?? 0, stood = kept.frames.find((frame) => frame.t >= pressed && frame.glance);
  expect((stood?.t ?? Number.POSITIVE_INFINITY) - pressed, "from his press to the summary in the pane, in ms").toBeLessThanOrEqual(AT_ONCE_MS);
  expect(kept.frames.filter((frame) => frame.t > (stood?.t ?? 0) && !frame.glance).map((frame) => frame.t - pressed), "the summary stands in every frame from then on, the new row's coming among them").toEqual([]);
  expect(kept.frames.at(-1)?.rows, "the new question is the list's one row").toEqual([later]);
  await expect(glanceOf(page)).toHaveCount(1);
  measured("beside the list: the stream's route " + String(took) + " ms and the summary " + String((stood?.t ?? 0) - pressed) + " ms after the press; the summary stood through the coming of a new row");
  // The question that came is answered, so that dev-prose asks nothing of a later case.
  await waitedOut(page, LIST_SETTLE_MS);
  await answered(page, later, typedIn(PROSE));
});

// His answer is on its way for as long as the case holds its call back from hera (support/parity.ts, `holdBack`): transmission going on, in his
// words. A declared question is listed some seconds after it is declared, longer than the longest hold a test can set, so the hold alone gives
// a new row no time to come. And the fixture's dev-prose asks one declared question at a time: the one declared meanwhile takes the first one's
// place, so hera, once she has the call, does not deliver that answer, and says so. What she says is the fleet's and is only noted; the page's
// part is held: the pane, and the row.
test("aQuestionThatComesWhileTheLastAnswerIsOnItsWayIsARowAndThePaneIsNeverAnEmptyItem", async ({ fresh, guard }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a pane beside the list");
  test.setTimeout(CASE_MS);
  const mine = mineOf("way");
  const page = await ownInbox(fresh, mine);
  const typed = typedIn(PROSE);
  const first = await onlyQuestionOpened(page, mine + ", the one row?");
  const held = await holdBack(page, "POST", "/v1/items/" + first + "/answer");
  const seen = await watchPane(page);
  await option(page, "A").click();
  await held.asked;
  await expect(page.getByTestId("strip-line")).toHaveText(ANSWERED);
  // Declared while the call is out: before J206 the list then showed a row, the clearing never ran, and the pane stood empty for good.
  const during = declaredPoll(mine + ", a question while it is sent?");
  await expect(rowOf(page, during)).toBeVisible({ timeout: ROW_WAIT_MS });
  await page.waitForTimeout(1_000);
  const came = (await seen()).frames.find((frame) => frame.rows.includes(during));
  expect([came?.strip, came?.path, came?.item], "the row came while his answer was on its way: the strip still his answer's, the pane the stream's").toEqual([ANSWERED, "/stream", null]);
  // The call goes on to hera, and she says what became of it.
  await held.release();
  await expect(page.getByTestId("strip-line"), "hera's word of the answer takes the strip").not.toHaveText(ANSWERED, { timeout: HOLD_S * 1_000 + ROW_WAIT_MS });
  await page.waitForTimeout(HOLD_S * 1_000 + AFTER_MS);
  const kept = await seen();
  const took = paneWentToTheStream(kept, "the last row, with a question coming while its answer is on its way");
  expect(kept.frames.at(-1)?.rows.includes(during), "the question that came is a row of the list").toBe(true);
  const lines: (string | null)[] = [];
  for (const frame of kept.frames) if (lines.length === 0 || lines.at(-1) !== frame.strip) lines.push(frame.strip);
  const refusals = takeLines(guard, CONFLICT_LINE);
  measured("beside the list: the stream's route " + String(took) + " ms after the press; the new row came " + String((came?.t ?? 0) - (kept.pressed ?? 0)) + " ms after it, his answer still on its way; the strip read "
    + JSON.stringify(lines) + "; rows at the end " + String(kept.frames.at(-1)?.rows.length) + (kept.frames.at(-1)?.rows.includes(first) === true ? ", the first among them" : ", the first none of them")
    + "; hera's refusals of a call " + String(refusals) + "; no frame drew an item's screen");
  expect(typedIn(PROSE), "nothing was typed for the answer to the question that was asked anew").toEqual(typed);
  await waitedOut(page, LIST_SETTLE_MS);
  await answered(page, during, typedIn(PROSE));
});

test("aLastAnswerThatHeraRefusesGivesItsItemBackAsARowAndThePaneStaysTheStreams", async ({ fresh, guard }) => {
  test.setTimeout(CASE_MS);
  const mine = mineOf("refusal");
  const page = await ownInbox(fresh, mine);
  const typed = typedIn(PROSE);
  const id = await onlyQuestionOpened(page, mine + ", the one row?");
  const lift = await refuse(page, "POST", "/v1/items/" + id + "/answer", REFUSED.status, REFUSED.code, REFUSED.reason);
  const seen = await watchPane(page);
  await option(page, "A").click();
  // The strip says that it did not go, with her line, in the danger's tone; and the item is a row of the list again, his to review.
  const line = page.getByTestId("strip-line");
  await expect(line).toHaveText("Not sent \u00B7 " + KEEP + " \u00B7 " + PROSE + " \u00B7 " + REFUSED.reason);
  await expect(page.getByTestId("strip")).toHaveAttribute("data-tone", "danger");
  await expect(rowOf(page, id), "the item is a row of the list again").toBeVisible();
  await expect(rowOf(page, id).getByTestId("row-not-sent")).toHaveCount(1);
  await page.waitForTimeout(AFTER_MS);
  await expect(page).toHaveURL(/\/stream$/);
  await expect(page.getByTestId("item"), "nothing opened by itself").toHaveCount(0);
  const took = paneWentToTheStream(await seen(), "the last row, its answer refused");
  expect(typedIn(PROSE), "nothing was typed into the pane").toEqual(typed);
  expect(takeLines(guard, CONFLICT_LINE), "the browser's own line for the one refusal").toBe(1);
  measured("a refused last answer: the stream's route " + String(took) + " ms after the press; the item a row again under `Not sent`");
  // hera takes it now: the item is answered for good, from its row's own screen.
  await lift();
  await waitedOut(page, LIST_SETTLE_MS);
  await answered(page, id, typed);
});

test("hisUndoOfTheLastAnswerInsideItsHoldGivesTheItemBackAsARowAndSendsNothing", async ({ fresh }) => {
  test.setTimeout(CASE_MS);
  const mine = mineOf("undo");
  const page = await ownInbox(fresh, mine);
  const typed = typedIn(PROSE);
  const id = await onlyQuestionOpened(page, mine + ", the one row?");
  const seen = await watchPane(page);
  await option(page, "A").click();
  await expect(page.getByTestId("strip-line")).toHaveText(ANSWERED);
  await expect(rowOf(page, id), "answered, the item is no row").toHaveCount(0);
  await page.getByTestId("strip-undo").click();
  // The item is a row of the list again; the pane stays the stream's, and the item's screen does not come back by itself.
  await expect(rowOf(page, id), "undone, the item is a row of the list again").toBeVisible();
  await expect(page.getByTestId("strip-undo")).toHaveCount(0);
  await page.waitForTimeout(HOLD_S * 1_000 + AFTER_MS);
  const kept = await seen();
  expect(typedIn(PROSE), "nothing was typed into the pane, the hold long over").toEqual(typed);
  expect(kept.frames.at(-1)?.rows.includes(id), "the row stands").toBe(true);
  const last = kept.frames.at(-1);
  expect([last?.path, last?.item], "the pane is the stream's, and no item's screen came back").toEqual(["/stream", null]);
  const lines: (string | null)[] = [];
  for (const frame of kept.frames) if (lines.at(-1) !== frame.strip || lines.length === 0) lines.push(frame.strip);
  measured("his Undo of the last answer: the strip read " + JSON.stringify(lines) + "; the item is a row again, the pane on " + String(last?.path) + " with "
    + (last?.item === null ? "no item's screen" : "the item's screen") + (last?.glance === true ? " and the fleet's summary" : ""));
  // Answered for good, from its row's own screen.
  await waitedOut(page, LIST_SETTLE_MS);
  await answered(page, id, typed);
});

// The tab's icon, by its link, and what the page's link names as it is served (index.html).
const TAB_ICON = 'head link[rel="icon"]', OWN_ICON = "/icons/icon-192.png";

// What an engine draws of the picture at `address`, at 64 pixels a side: how many of its pixels are the badge's red, how many of the red disc's
// own square are near white, which is its digit, and the pixel at the lower left corner, the icon's ground, where no badge reaches.
function iconPixels(address: string): Promise<{ side: number[]; red: number; white: number; corner: number[] }> {
  return new Promise((resolve, reject) => {
    const picture = new Image();
    picture.addEventListener("error", () => reject(new Error("the icon's address is no picture")));
    picture.addEventListener("load", () => {
      const canvas = document.createElement("canvas");
      canvas.width = 64;
      canvas.height = 64;
      const pen = canvas.getContext("2d");
      if (pen === null) {
        reject(new Error("no canvas in the test's page"));
        return;
      }
      pen.drawImage(picture, 0, 0, 64, 64);
      const { data } = pen.getImageData(0, 0, 64, 64);
      let red = 0, white = 0;
      for (let y = 0; y < 64; y += 1) for (let x = 0; x < 64; x += 1) {
        const at = (y * 64 + x) * 4, r = data[at] ?? 0, g = data[at + 1] ?? 0, b = data[at + 2] ?? 0;
        if (r > 190 && g < 80 && b < 70) red += 1;
        else if (x >= 20 && y < 44 && r > 235 && g > 235 && b > 235) white += 1;
      }
      const corner = (63 * 64 + 2) * 4;
      resolve({ side: [picture.naturalWidth, picture.naturalHeight], red, white, corner: [data[corner] ?? -1, data[corner + 1] ?? -1, data[corner + 2] ?? -1] });
    });
    picture.src = address;
  });
}

// J228 (John, 2026-12-16: "I'm also not yet seeing badges or notifications from Firefox related to my Agent Inbox app"): a pinned tab shows its
// icon and no title, and Firefox has no app badge, so the count the title carries is drawn on the tab's icon (src/ui/tabIcon.ts). An Inbox that
// lists nothing has the page's own icon, as served; the one question listed, the title reads `(1) Inbox` and the icon's link names a PNG of the
// page's own drawing, 64 pixels a side, with a red disc and a white digit on the icon's ground; and his answer, which empties the list at the
// press, gives the link back what it named. What a browser's tab strip then paints is no headless engine's to show: the link is what it reads.
test("theTabsIconCarriesTheTitlesCountAndIsThePagesOwnAgainWhenTheInboxEmpties", async ({ fresh }) => {
  test.setTimeout(CASE_MS);
  const mine = mineOf("tab icon");
  const page = await ownInbox(fresh, mine);
  const icon = page.locator(TAB_ICON);
  await expect(page.getByTestId("stream-clear")).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(page).toHaveTitle("Inbox");
  await expect(icon, "an Inbox that lists nothing: the page's own icon").toHaveAttribute("href", OWN_ICON);
  const typed = typedIn(PROSE);
  const id = declaredPoll(mine + ", the one row?");
  await expect(rowOf(page, id)).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(page).toHaveTitle("(1) Inbox");
  await expect(icon, "one row listed: the icon is the page's drawing").toHaveAttribute("href", /^data:image\/png;base64,[A-Za-z0-9+\/]+=*$/);
  const drawn = await page.evaluate(iconPixels, (await icon.getAttribute("href")) ?? "");
  expect(drawn.side, "the drawing's size").toEqual([64, 64]);
  // A disc of radius 22 is some 1,520 pixels: most of them red, and the digit's white among them, where the page's own icon has neither.
  expect(drawn.red, "the red of the disc, in pixels").toBeGreaterThan(900);
  expect(drawn.white, "the white of the digit, in pixels").toBeGreaterThan(60);
  expect(drawn.corner, "the icon's ground, where no badge reaches").toEqual([21, 23, 26]);
  const own = await page.evaluate(iconPixels, OWN_ICON);
  expect([own.red, own.corner], "the page's own icon: no red, and the same ground").toEqual([0, [21, 23, 26]]);
  // His answer: the list reads clear at the press, the title is the word alone, and the icon is the page's own again.
  await open(page, rowOf(page, id));
  await expect(option(page, "A")).toBeEnabled({ timeout: ROW_WAIT_MS });
  await page.waitForTimeout(HAND_MS);
  await option(page, "A").click();
  await expect(page.getByTestId("stream-clear")).toBeVisible();
  await expect(page).toHaveTitle("Inbox");
  await expect(icon, "the Inbox emptied: the page's own icon again").toHaveAttribute("href", OWN_ICON);
  await keepRecorded(page, typed);
  await expect(icon).toHaveAttribute("href", OWN_ICON);
});
