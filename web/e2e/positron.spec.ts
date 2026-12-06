// Positron text end to end (the design's P9 and section 8; C1.6), against
// the fixture fleet, in both engines, as far as this phase's screens go: the
// row of a Positron item and its item's screen. The text of such an item is
// read from hera each time it is shown and lives in the page's memory alone:
// a row reads `Positron item` until its text has come; the item's screen is
// titled `Positron item` and its entry of the history holds its item's id
// and no word; after a reload nothing the page keeps holds a word of the
// question, of its options, of its session or of that session's pane, and
// the screen reads `Positron item` until the text is read again; a page that
// is hidden is covered and drops the text, the title in the strip's line of
// a row just marked read with it; and a page that cannot reach hera offers a
// Positron item no answer, by a button, a swipe or the outbox. And, with the
// dashboard, a Positron session's detail and its pane, whose text the fleet's
// model and the pane's hold in memory and nowhere else (C1.6, S13.13): the
// last test of this file. And, before it, the parity pass's Task 34, the
// cases 34 and 37 of the reviews' list: what John typed into the Reply's
// sheet of a Positron item is gone with the sheet once the page was hidden,
// and once it stood idle for ten minutes; and after those ten minutes a key
// alone brings the item's text back. A Positron chat has a spec of its own
// (chat-positron.spec.ts).
//
// What the page keeps is read from the page itself (`dump`): every record of
// its database, the cache storage, the title, the URL and the state of the
// history's entry. What it draws is read from its document (`drawn`): the
// text and every attribute of every element. What a screen's script holds in
// its memory no test of a page can read: that is the unit tests' to hold. A
// read that a test holds back (`holdBack`) is held for a moment only, well
// inside the time a call of the client waits for its answer.
//
// The run has one fleet, which the four projects use one after another, and
// a session's declared question stands until it is answered: each test
// declares its own and ends with it answered, once dev-positron's pane holds
// the answer (web/README.md, "The waits a spec respects"). The last test
// declares nothing and types nothing: it reads the session's detail and its
// pane, and leaves the pane by its own way back.
//
// The ten idle minutes are the page's clock's, which the test holds
// (tenIdleMinutes): what the page signs under a clock ten minutes on hera
// refuses, so nothing of the page's may reach hera while its clock is there
// (the parity plan's decision 12).
import type { Locator, Page, Route } from "@playwright/test";
import { IDLE_PURGE_MS } from "../src/core/positron/purge";
import { SWIPE_BUTTON_PX } from "../src/core/stream/swipe";
import { isItemId, isSessionId } from "../src/core/wire/ids";
import { expect, LIVE_WAIT_MS, paced, takeLines, test } from "./fixtures";
import { ownDevice } from "./support/chat";
import { objectOf, withItem } from "./support/digest";
import { readEnv } from "./support/env";
import { declare, paneText, scan } from "./support/fleet";
import { openFleet, openSession, paneRequests, TOO_MANY_LINE } from "./support/fleetPage";
import {
  alter, answersOf, dump, FRAMES_MS, goOffline, goOnline, HAND_MS, HOLD_S, itemWrites, letPass, LIST_SETTLE_MS, live, member, open, openStream, option, outbox,
  RECORDED_WAIT_MS, ROW_WAIT_MS, rowButton, rowOf, setVisibility, stopClock, takeCutLines, waitedOut, watch, WRITE_WAIT_MS,
} from "./support/page";
import type { Watched } from "./support/page";
import { answerFrom, refuse } from "./support/parity";

// The question that each test declares for dev-positron, with its two options.
const ASK = "Retry the fixture shard on lane seven?";
const DECLARATION: readonly string[] = ["--ask", ASK, "--option", "A|Retry it", "--option", "B|Skip it", "--blocking"];
// Words of the question, of its options and of its session, which nothing the page keeps may hold.
const WORDS: readonly string[] = ["lane seven", "Retry it", "Skip it", "dev-positron"];
// What dev-positron's pane shows once it has taken option A.
const RETRIED = "> Retry it";
// What stands where a Positron item's text is not held: a row's title, the item's bar, and the page's title (the design, section 8).
const POSITRON_ITEM = "Positron item";

// How long a row or a screen has to read its text once the read that brings it is let go.
const TEXT_WAIT_MS = 10_000;
// How long hera has to say a question just declared a second time: its item comes at one revision and goes to the
// next within seconds, and a row whose text was read at the first is drawn withheld again at the second, until its
// text is read anew (web/README.md, "The waits a spec respects"; the same time as e2e/stream.spec.ts gives it).
const SECOND_WORD_MS = 12_000;
// A test waits for the fleet to page its question, for hera to say it twice, and for the pane to take the answer.
const POSITRON_TEST_MS = 240_000;
// The pointer id of the finger that swipes.
const SWIPE_FINGER = 33;
// What a row's trailing edge offers a question, by `data-action`: Mark read, and Chat where the session takes one.
const OTHER_EDGE: readonly string[] = ["read", "chat"];
// What the strip reads of a Mark read while hera holds it, beside its Undo (`markedRead` of src/core/lines.ts): with
// the session's title while the device holds the item's text, and with `Positron item` in its place from the purge on.
const MARKED_READ = "Marked read \u00B7 dev-positron";
const MARKED_READ_WITHHELD = "Marked read \u00B7 " + POSITRON_ITEM;
// How far past one button's width a finger goes to leave an edge's buttons showing.
const PAST_A_BUTTON_PX = 28;
// How much of a last response's first block the dashboard's test looks for in what the page keeps.
const SAID_HEAD = 40;
// The shortest text that is searched for inside a longer one: a shorter one, as a reply of one word, is searched
// for as a whole string, since so short a text may stand inside another's words.
const LONG_TEXT = 10;
// What the pane's program draws before a line: the bullet before a response, the mark before a typed line, and the composer's prompt.
const PANE_PREFIX = /^[\s>\u23FA\u276F]+/;
// Within how long a page shown again reads its pane: the hand-over's second, and hera's answer.
const TURN_WAIT_MS = 5_000;
// The name, on a page's `window`, of what the recorder of the pane's turns keeps.
const TURNS = "e2ePositronTurns";
// Every read of a declared question, whole: the path ends with the item's id, so no write to the item is named.
const ASK_READS = "**/v1/items/ask:*";
// What John types into a Reply's sheet and never sends: words of his own, which stand in no word of the question.
const NEVER_SENT = "a word about the ninth lane, never sent";
// The Reply that a router's free-text row gives an item (C1.2), by which the page opens its one-line text sheet.
const A_REPLY = { enabled: true, via: "router-text", reason: null };
// The session's tick, which finds the idle purge due (src/main.tsx), a second apart.
const TICK_MS = 1_000;
// How long a test looks for a request that must not have gone.
const NOTHING_ASKED_MS = 2_000;
// The methods the client asks hera by.
const METHODS: readonly string[] = ["GET", "POST", "PUT", "DELETE"];
// The path of a read of one item whole: the item's id follows, and nothing after it.
const WHOLE_READ = /^\/v1\/items\/[^/]+$/;
// The path of a read of the rows' text (`GET /v1/items?ids=`), which the read of the open items shares and no read of an item whole ends with.
const ROW_READS = "/v1/items";

// The question declared for dev-positron and paged: its item's id.
function ask(): string {
  const id = "ask:" + declare("dev-positron", [...DECLARATION]);
  scan();
  return id;
}

// The rows' read of their text that names the item `id`, and the read of that item whole.
function rowReadsOf(id: string): (url: URL) => boolean {
  return (url) => url.pathname === "/v1/items" && (url.searchParams.get("ids") ?? "").split(",").includes(id);
}
function wholeReadsOf(id: string): (url: URL) => boolean {
  return (url) => url.pathname === "/v1/items/" + id;
}
// Every read of the rows' text, whichever items it names.
function rowReads(url: URL): boolean {
  return url.pathname === "/v1/items" && url.searchParams.has("ids");
}

interface Held {
  // How many requests have been held back or passed on so far.
  asked(): number;
  // Every request held goes on to hera, and every later one goes at once.
  letGo(): void;
}

// From now on each request of the page that `named` picks waits, unanswered,
// until `letGo` is called, and then goes on to hera as it stands: what the
// page shows meanwhile is what it shows before the text has come.
async function holdBack(page: Page, named: (url: URL) => boolean): Promise<Held> {
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => { release = resolve; });
  let asked = 0;
  await page.route(named, async (route) => {
    asked += 1;
    await released;
    await route.continue();
  });
  return { asked: () => asked, letGo: () => { release(); } };
}

// The row is drawn and within the list's box, where a row asks for its text.
async function onScreen(row: Locator): Promise<void> {
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  await row.scrollIntoViewIfNeeded();
}

// The row reads its session's title and its question, and goes on reading
// them once hera has said the question a second time.
async function textHasCome(page: Page, row: Locator): Promise<void> {
  const title = row.getByTestId("row-title");
  await expect(title).toHaveText("dev-positron", { timeout: ROW_WAIT_MS });
  await page.waitForTimeout(SECOND_WORD_MS);
  await expect(title).toHaveText("dev-positron", { timeout: ROW_WAIT_MS });
  await expect(row.getByTestId("row-line")).toHaveText(ASK);
}

// What a row's own buttons do, in their order, by what `data-action` says of each.
function actionsOf(row: Locator): Promise<(string | null)[]> {
  return row.getByTestId("row-action").evaluateAll((all) => all.map((one) => one.getAttribute("data-action")));
}

// The lines of a pane's text that say something: each without the white
// space about it, and none that holds no letter and no digit, as a line of
// the composer's frame.
function linesOf(pane: string): string[] {
  return pane.split("\n").map((line) => line.trim()).filter((line) => /[\p{L}\p{Nd}]/u.test(line));
}

// The last line that a pane shows as typed into its session; undefined where it shows none.
function lastTyped(pane: string): string | undefined {
  return pane.split("\n").filter((line) => line.startsWith("> ")).at(-1);
}

// Every string that `value` holds, at any depth, a key of an object not among them.
function stringsOf(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value !== "object" || value === null) return [];
  return Object.values(value).flatMap(stringsOf);
}

// Everything the page draws, as its document's markup: the text and every
// attribute of every element, an accessible name among them, under the cover
// or not.
function drawn(page: Page): Promise<string> {
  return page.evaluate(() => document.documentElement.outerHTML);
}

// The question on the item's screen is answered with its option A: hera takes
// the answer, and dev-positron's pane comes to hold it. The pane draws every
// line it was typed from its top, and lets the oldest go once they fill it,
// so what is awaited is a pane that has changed and whose last typed line is
// the answer, and no count of its lines.
async function answeredOnScreen(page: Page, seen: Watched, id: string): Promise<void> {
  const before = paneText("dev-positron");
  await option(page, "A").click();
  await expect.poll(() => seen.responses("POST", "/v1/items/" + id + "/answer").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  await expect.poll(() => {
    const now = paneText("dev-positron");
    return now === before ? null : lastTyped(now);
  }, { message: "dev-positron's pane holds its answer", timeout: RECORDED_WAIT_MS }).toBe(RETRIED);
}

// A swipe on `row` by one finger, as dispatched pointer events of the type
// `touch`: down at `fromX`, across by `by` CSS pixels in two moves, the first
// of which takes the direction, and held there (as e2e/stream.spec.ts swipes
// a row). The function given back lifts the finger where it is.
async function swipe(row: Locator, fromX: number, by: number): Promise<() => Promise<void>> {
  const box = await row.boundingBox();
  if (box === null) throw new Error("the row to swipe is not drawn");
  const finger = { pointerId: SWIPE_FINGER, pointerType: "touch", isPrimary: true, clientY: box.y + box.height / 2 };
  const control = row.getByTestId("row-open");
  await control.dispatchEvent("pointerdown", { ...finger, clientX: fromX });
  await control.dispatchEvent("pointermove", { ...finger, clientX: fromX + 30 * Math.sign(by) });
  await control.dispatchEvent("pointermove", { ...finger, clientX: fromX + by });
  return () => row.dispatchEvent("pointerup", { ...finger, clientX: fromX + by });
}

// Whether what the page keeps holds `text`: `kept` is the dump as it
// stands, and `strings` every string of it. A text of LONG_TEXT characters or
// more is searched for as JSON writes it, so that a quotation mark or a
// backslash in it hides nothing, and a shorter one as a whole string.
function keeps(kept: string, strings: readonly string[], text: string): boolean {
  return text.length >= LONG_TEXT ? kept.includes(JSON.stringify(text).slice(1, -1)) : strings.some((one) => one.trim() === text);
}

// In the page: the first block of the text under `response`, a last
// response as Markdown draws it, without the white space about it; the whole
// text where it is drawn in no block. A stored response would hold its
// blocks apart, so one block is what a search can find.
function firstBlock(response: Element): string {
  return ((response.firstElementChild ?? response).textContent ?? "").trim();
}

// In the page: from now on, whose turn the pane's screen says it is
// (`data-turn`), noted wherever it changed. A view that was hidden and shown
// again is `away` for a moment that a poll of the test's may miss.
function noteTurns(name: string): void {
  const turns: string[] = [];
  Reflect.set(window, name, turns);
  const note = (): void => {
    const now = document.querySelector('[data-testid="pane"]')?.getAttribute("data-turn") ?? null;
    if (now !== null && turns[turns.length - 1] !== now) turns.push(now);
  };
  new MutationObserver(note).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-turn"] });
  note();
}

// Ten idle minutes of a page whose clock stands (stopClock), with an item's
// screen in front (`item`): the clock is put IDLE_PURGE_MS on, which runs no
// timer, and is then let pass a tenth of a second at a time until the
// session's tick, a second apart, has found the purge due and the item's
// screen holds no text; a tick's time and one step more at the most. So the
// tick that purged fell in the last step, and none follows for the best part
// of a second.
//
// The clock is put on and not run through the ten minutes. Under a clock
// that stands, no byte of the stream arrives in the page's time, and run
// through, the stream's own 45 s without one would end it (STREAM_IDLE_MS of
// src/core/net/stream.ts), and the page would sign its next sync out of
// hera's 60 s: ten idle minutes with hera heard do neither.
async function tenIdleMinutes(page: Page, item: Locator): Promise<void> {
  await page.clock.setSystemTime((await page.evaluate(() => Date.now())) + IDLE_PURGE_MS);
  for (let passed = 0; passed <= TICK_MS; passed += FRAMES_MS) {
    await letPass(page, FRAMES_MS);
    if ((await item.getAttribute("data-bar")) === "loading") return;
  }
  throw new Error("the page's tick found no idle purge due within a second of the ten minutes");
}

// The page's clock is the machine's again, and runs: for a page whose clock
// stood ten minutes on, before anything of its is to reach hera, which takes
// a signature made within 60 s of its own clock.
async function clockAsTheMachines(page: Page): Promise<void> {
  await page.clock.setSystemTime(Date.now());
  await page.clock.resume();
}

// Every request the context's pages have made so far, each as its method and its path, sorted.
function asked(seen: Watched): string[] {
  return METHODS.flatMap((method) => seen.paths(method).map((path) => method + " " + path)).sort();
}

// The requests among `now` that `before` does not hold, each counted as often as it was made more.
function askedSince(before: readonly string[], now: readonly string[]): string[] {
  const left = [...before];
  return now.filter((one) => {
    const at = left.indexOf(one);
    if (at === -1) return true;
    left.splice(at, 1);
    return false;
  });
}

// In the page: whether a field holds `sought`.
function fieldHolds(sought: string): boolean {
  return Array.from(document.querySelectorAll("textarea, input"))
    .some((field) => (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) && field.value.includes(sought));
}

// Whether a field of the page holds `text` now: a field's own value is no part of the document's markup (`drawn`).
function aFieldHolds(page: Page, text: string): Promise<boolean> {
  return page.evaluate(fieldHolds, text);
}

// From now on each read of an item whole that hera has answered so far is
// answered by the test, with what hera answered that read last, as `seen`
// noted it, and does not reach hera (answerFrom): for a page whose clock is
// about to stand ten minutes on. An item's screen that stands idle reads
// no item whole; at John's next input it reads the item shown and the one
// next in its pass (nextInPass). The function that is given back ends the
// routes.
async function wholeReadsAsHeraServed(page: Page, seen: Watched): Promise<() => Promise<void>> {
  const paths = [...new Set(seen.paths("GET").filter((path) => WHOLE_READ.test(path)))];
  const ends: (() => Promise<void>)[] = [];
  for (const path of paths) {
    const last = seen.responses("GET", path).at(-1);
    if (last?.status !== 200) throw new Error("hera's last answer to GET " + path + " was no item: " + String(last?.status));
    ends.push(await answerFrom(page, "GET", path, last.json));
  }
  return async () => {
    for (const end of ends) await end();
  };
}

// From now on each read of the rows' text (`GET /v1/items?ids=`, rowReads)
// is answered by the test, with what hera answered such a read last, and
// does not reach hera: for a page whose clock is about to stand ten minutes
// on. Since 2026-11-30 the page asks for its rows' text as soon as it may
// hold text again, and no longer only at its next tick, which a stopped
// clock never reaches: so John's first input after an idle purge is one such
// read too, beside the item's own. hera's answer to one is told from its
// answer to the read of the open items, which has the same path, by that
// one's `head`. The function that is given back ends the route.
async function rowReadsAsHeraServed(page: Page, seen: Watched): Promise<() => Promise<void>> {
  const served = (): unknown[] => seen.responses("GET", ROW_READS)
    .filter((answer) => answer.status === 200 && Array.isArray(member(answer.json, "items")) && member(answer.json, "head") === undefined)
    .map((answer) => answer.json);
  await expect.poll(() => served().length, "hera's answers to the reads of the rows' text").toBeGreaterThan(0);
  const body = JSON.stringify(served().at(-1));
  const taken = (route: Route): Promise<void> => route.fulfill({ status: 200, contentType: "application/json", body });
  await page.route(rowReads, taken);
  return () => page.unroute(rowReads, taken);
}

// The whole read of the item next in the pass of an item's screen that shows
// the item whose whole read is `shown`; undefined where the pass has none.
// An item's screen draws two items, the one shown and the one its pass comes
// to next (`slots` of src/core/item/pager.ts), and reads each whole: so the
// item next in the pass is the last item read whole that is not the one
// shown.
//
// A purge takes the whole copy of each (`leftFront` of
// src/core/item/copies.ts). From the purge of ten idle minutes until John's
// next input the screen asks hera for neither again, a personal item no
// more than a Positron one (`refresh` of src/core/item/screenModel.ts, the
// session's `idled`; the unit test
// `anIdlePageReadsNoItemWholeUntilJohnsNextInput`): an idle page asks
// nothing. His next input reads both, once each: the session hears it, and
// the item's model hears the session (its `shows`; the fix wave's Task 53).
// Cases 34 and 37 each pin that their pass has such an item.
function nextInPass(seen: Watched, shown: string): string | undefined {
  return seen.paths("GET").filter((path) => WHOLE_READ.test(path) && path !== shown).at(-1);
}

// From now on each touch the page reports (`POST /v1/presence`, CC-16) is
// answered by the test as hera answers one, with an empty 204, and does not
// reach hera: for a page whose clock stands ten minutes on, whose first key
// is a touch that hera would refuse for its signature's time. The function
// that is given back ends the route.
async function touchesTaken(page: Page): Promise<() => Promise<void>> {
  const named = (url: URL): boolean => url.pathname === "/v1/presence";
  const taken = (route: Route): Promise<void> => route.fulfill({ status: 204 });
  await page.route(named, taken);
  return () => page.unroute(named, taken);
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("noTextOfAPositronItemOutlivesItsScreen", async ({ page, profile }) => {
  test.setTimeout(POSITRON_TEST_MS);
  const seen = watch(profile.context);
  const id = ask();
  // The row's read of its text is held back from the row's first drawing on.
  const rowReads = await holdBack(page, rowReadsOf(id));
  await openStream(page);
  const row = rowOf(page, id), title = row.getByTestId("row-title"), line = row.getByTestId("row-line");
  const item = page.getByTestId("item"), question = page.getByTestId("panel-question");

  // The row first reads `Positron item`, with no line of its question; within 10 s of its read it reads its session and the question.
  await onScreen(row);
  await expect.poll(rowReads.asked, { message: "the row asks for its text", timeout: ROW_WAIT_MS }).toBeGreaterThan(0);
  await expect(title).toHaveText(POSITRON_ITEM);
  await expect(line).toHaveCount(0);
  rowReads.letGo();
  await expect(title).toHaveText("dev-positron", { timeout: TEXT_WAIT_MS });
  await textHasCome(page, row);

  // The item's screen shows the text, under a title and an entry of the history that hold none of it.
  await open(page, row);
  await expect(item).toHaveAttribute("data-positron", "true");
  await expect(question).toHaveText(ASK);
  await expect(page.getByTestId("item-asker")).toHaveText("dev-positron");
  await expect(page).toHaveTitle(POSITRON_ITEM);
  expect(await page.evaluate(() => history.state as unknown)).toEqual({ v: 1, item_id: id });

  // After a reload the screen reads `Positron item` where the text will be, until the item is read whole again.
  const wholeReads = await holdBack(page, wholeReadsOf(id));
  await paced(page);
  await page.reload();
  await expect(item).toHaveAttribute("data-item", id, { timeout: LIVE_WAIT_MS });
  await expect(item).toHaveAttribute("data-bar", "loading");
  await expect(item).toHaveAttribute("data-positron", "true");
  await expect(page.getByTestId("bar-loading")).toHaveText(POSITRON_ITEM);
  await expect(question).toHaveCount(0);
  await expect(page.getByTestId("option")).toHaveCount(0);
  await expect(page).toHaveTitle(POSITRON_ITEM);
  await expect.poll(wholeReads.asked, { message: "the item is asked for whole again", timeout: LIVE_WAIT_MS }).toBeGreaterThan(0);

  // And nothing the page keeps holds a word of the question, of its options, of its session or of that session's pane.
  const kept = await dump(page);
  for (const text of [...WORDS, ...linesOf(paneText("dev-positron"))]) expect(kept.includes(text), "what the page keeps holds: " + text).toBe(false);
  const parsed: unknown = JSON.parse(kept);
  expect(member(parsed, "title")).toBe(POSITRON_ITEM);
  expect(new URL(String(member(parsed, "href"))).pathname).toMatch(/^\/item\/[0-9a-f]{16}$/);
  // The entry's state is the identifier it was given, and every string in it has a form of C0.5's.
  const state = member(parsed, "state");
  expect(state).toEqual({ v: 1, item_id: id });
  for (const text of stringsOf(state)) expect(isItemId(text) || isSessionId(text), "a string of the history's state: " + text).toBe(true);

  // The text is read again, and the question is answered as it then reads.
  wholeReads.letGo();
  await expect(item).toHaveAttribute("data-bar", "options", { timeout: TEXT_WAIT_MS });
  await expect(question).toHaveText(ASK);
  await answeredOnScreen(page, seen, id);
});

test("hidingThePageCoversItAndDropsTheText", async ({ page, profile }) => {
  test.setTimeout(POSITRON_TEST_MS);
  const seen = watch(profile.context);
  const id = ask();
  await openStream(page);
  const row = rowOf(page, id), title = row.getByTestId("row-title"), line = row.getByTestId("row-line"), cover = page.getByTestId("cover");
  await onScreen(row);
  await textHasCome(page, row);
  await expect(cover).toBeHidden();

  // Hidden, the page is covered, and the row under the cover holds its text no more.
  const rowReads = await holdBack(page, rowReadsOf(id));
  await setVisibility(page, "hidden");
  await expect(cover).toBeVisible();
  await expect(title).toHaveText(POSITRON_ITEM);
  await expect(line).toHaveCount(0);
  expect(rowReads.asked(), "a hidden page asks for no text").toBe(0);

  // Shown again, the row reads `Positron item` until the read it then makes has brought its text back.
  await setVisibility(page, "visible");
  await expect(cover).toBeHidden();
  await expect(title).toHaveText(POSITRON_ITEM);
  await expect.poll(rowReads.asked, { message: "the row asks for its text again", timeout: LIVE_WAIT_MS }).toBeGreaterThan(0);
  await expect(title).toHaveText(POSITRON_ITEM);
  await expect(line).toHaveCount(0);
  rowReads.letGo();
  await expect(title).toHaveText("dev-positron", { timeout: TEXT_WAIT_MS });
  await expect(line).toHaveText(ASK);

  await open(page, row);
  await answeredOnScreen(page, seen, id);
});

// The lead's ruling of 2026-12-05, on what the browser runs of that day measured at his return to the window: a hidden page drops a Positron
// item's text, and its options with it; shown again, the item's screen reads `Positron item` until the read that brings the text back has come,
// some 60 ms on the fixture and as long as hera's Positron host takes in use. No control stands where an option stood meanwhile, so a press there,
// as his first click back in the window is, gave no click and found nothing that waits: nothing was sent, and nothing said. The screen now marks
// its ground as waiting while options it drew are away, and the page says `Not taken. Press again.` for that press. The read is held back here,
// so that the press falls in the gap; let go, the options are back, and his press on one is his answer.
test("aPressWhereAPositronItemsOptionStoodWhileItsTextIsReadBackIsToldNotTaken", async ({ page, profile }, info) => {
  test.setTimeout(POSITRON_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const seen = watch(profile.context);
  const id = ask();
  await openStream(page);
  const row = rowOf(page, id), item = page.getByTestId("item"), first = option(page, "A"), notice = page.getByTestId("stream-line");
  await onScreen(row);
  await textHasCome(page, row);
  await open(page, row);
  await expect(first).toBeEnabled();
  expect(await item.getAttribute("data-waits"), "an item whose options stand has nothing away").toBeNull();
  const box = await first.boundingBox();
  if (box === null) throw new Error("the first option is not drawn");
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  if (!phone) await page.mouse.move(x, y);

  // Hidden, the text goes; shown, the read that brings it back waits with the test.
  const whole = await holdBack(page, wholeReadsOf(id));
  await setVisibility(page, "hidden");
  await expect(item).toHaveAttribute("data-bar", "loading");
  await setVisibility(page, "visible");
  await expect(page.getByTestId("cover")).toBeHidden();
  await expect.poll(whole.asked, { message: "the screen asks for its item's text again", timeout: LIVE_WAIT_MS }).toBeGreaterThan(0);
  await expect(item).toHaveAttribute("data-bar", "loading");
  await expect(item, "the screen's ground waits while its options are away").toHaveAttribute("data-waits", "true");
  await expect(page.getByTestId("option")).toHaveCount(0);
  await expect(notice).toHaveText("");

  // His press where the option stood: told, and nothing sent.
  if (phone) await page.touchscreen.tap(x, y);
  else {
    await page.mouse.down();
    await page.mouse.up();
  }
  await expect(notice).toHaveText("Not taken. Press again.");
  expect(itemWrites(seen), "nothing was written to any item").toEqual([]);

  // The text back, the options stand and the ground waits no more: his press on one is his answer.
  whole.letGo();
  await expect(first).toBeEnabled({ timeout: TEXT_WAIT_MS });
  expect(await item.getAttribute("data-waits")).toBeNull();
  await answeredOnScreen(page, seen, id);
});

test("offlineAPositronItemTakesNoAnswerAndNoSwipe", async ({ page, profile, guard }, info) => {
  test.setTimeout(POSITRON_TEST_MS);
  const seen = watch(profile.context);
  const id = ask();
  await openStream(page);
  const row = rowOf(page, id), item = page.getByTestId("item");
  await onScreen(row);
  await textHasCome(page, row);
  await expect(answersOf(row), "in reach of hera the row offers its answers").toHaveCount(2);
  expect((await actionsOf(row)).filter((action) => !OTHER_EDGE.includes(action ?? ""))).toEqual(["answer:A", "answer:B"]);

  // Out of hera's reach and loaded again, the row is a Positron item's: no title, no line, and no answer among its buttons.
  await goOffline(page);
  await paced(page);
  await page.reload();
  await expect(page.getByTestId("freshness")).toHaveText(/^Offline/, { timeout: LIVE_WAIT_MS });
  await onScreen(row);
  await expect(row.getByTestId("row-title")).toHaveText(POSITRON_ITEM);
  await expect(row.getByTestId("row-line")).toHaveCount(0);
  // Its answering edge offers Open alone; Mark read and Chat are the other edge's, and answer nothing.
  await expect(answersOf(row)).toHaveCount(0);
  expect((await actionsOf(row)).filter((action) => !OTHER_EDGE.includes(action ?? ""))).toEqual(["open"]);

  if (info.project.name.endsWith("-phone")) {
    // A full swipe names nothing and leaves the one button, Open, which opens the item.
    await waitedOut(page, LIST_SETTLE_MS);
    const width = (await row.boundingBox())?.width ?? 0;
    const lift = await swipe(row, 40, Math.ceil(width * 0.6) + 8);
    await expect(row).toHaveAttribute("data-swiping", "true");
    await expect(row.getByTestId("swipe-label")).toHaveCount(0);
    await lift();
    await expect(row.getByTestId("swipe-action")).toHaveText(["Open"]);
    await row.getByTestId("swipe-action").click();
    await expect(item).toHaveAttribute("data-item", id);
  } else {
    await open(page, row, "loading");
  }
  // The item's screen has no text to answer on.
  await expect(item).toHaveAttribute("data-bar", "loading");
  await expect(page.getByTestId("bar-loading")).toHaveText(POSITRON_ITEM);
  await expect(page.getByTestId("option")).toHaveCount(0);
  // Nothing was written to any item, and nothing waits to be.
  expect(await outbox(page), "the outbox of a page that showed a Positron item offline").toEqual([]);
  expect(itemWrites(seen)).toEqual([]);

  // In reach of hera again, the text is read and the question is answered.
  await goOnline(page);
  await expect(item).toHaveAttribute("data-bar", "options", { timeout: LIVE_WAIT_MS });
  await expect(page.getByTestId("panel-question")).toHaveText(ASK);
  await answeredOnScreen(page, seen, id);
  takeCutLines(guard);
});

// A Positron item whose text hera refuses to be read (the audit of 2026-12-04, 18). Its bar reads `Positron item`
// while the text is away, right as a wait; and it read the same once hera had refused the read, where no text is on
// its way and he waited for nothing: her line stood two seconds on the page's notice and was gone. The bar now says
// her line in the wait's place, in her words, with what he can do about it under it, the session's Terminal view.
// Here both reads of the question's text are refused as hera refuses a device past its rate, with a wait no read
// waits out: the rows' read and the read of the item whole. Once hera answers again and the page asks anew, as it
// does when it comes back to the front, the text comes and the question is answered.
test("aPositronItemWhoseReadHeraRefusesSaysHerLineInItsBarWithTheTerminalView", async ({ page, profile, guard }) => {
  test.setTimeout(POSITRON_TEST_MS);
  const seen = watch(profile.context);
  const id = ask();
  const LIMIT = "Too many requests: wait 30 s.";
  const endRows = await refuse(page, "GET", ROW_READS, 429, "rate_limited", LIMIT, { retry_after_s: 30 });
  const endWhole = await refuse(page, "GET", "/v1/items/" + id, 429, "rate_limited", LIMIT, { retry_after_s: 30 });
  await openStream(page);
  const row = rowOf(page, id), item = page.getByTestId("item"), bar = item.getByTestId("bar");
  await onScreen(row);
  await expect(row.getByTestId("row-title")).toHaveText(POSITRON_ITEM);
  await open(page, row, "loading");
  // hera's line, where the wait's stood, and the Terminal view under it: the bar's one control, live once the screen's settle time is over.
  const said = bar.getByTestId("bar-refused"), view = bar.getByTestId("bar-pane");
  await expect(said).toHaveText(LIMIT, { timeout: LIVE_WAIT_MS });
  await expect(page.getByTestId("bar-loading")).toHaveCount(0);
  await expect(page.getByTestId("option")).toHaveCount(0);
  await expect(view).toHaveText("Terminal view");
  await expect(view).toBeEnabled();
  expect(await bar.locator("button:visible").evaluateAll((all) => all.map((one) => one.getAttribute("data-testid")))).toEqual(["bar-pane"]);
  // It stands: no read follows by itself, and the line does not go with the notice's two seconds.
  await page.waitForTimeout(3_000);
  await expect(said).toHaveText(LIMIT);
  // Terminal view: the session's, pushed over the item, whose way back returns to it under the same bar.
  await view.click();
  const pane = page.getByTestId("pane");
  await expect(pane).toBeVisible();
  expect(isSessionId((await pane.getAttribute("data-session")) ?? "")).toBe(true);
  await page.getByTestId("pane-back").click();
  await expect(pane).toHaveCount(0);
  await expect(item).toHaveAttribute("data-item", id);
  await expect(said).toHaveText(LIMIT);
  expect(itemWrites(seen), "nothing was written to the item").toEqual([]);

  // hera answers again; the page, put away and brought back, asks anew: the text comes, the answers with it, and the question is answered.
  await endRows();
  await endWhole();
  await setVisibility(page, "hidden");
  await setVisibility(page, "visible");
  await expect(item).toHaveAttribute("data-bar", "options", { timeout: LIVE_WAIT_MS });
  await expect(page.getByTestId("panel-question")).toHaveText(ASK);
  await expect(page.getByTestId("bar-refused")).toHaveCount(0);
  await answeredOnScreen(page, seen, id);
  // The browser's own lines for the refusals staged here are taken out of the guard.
  expect(takeLines(guard, TOO_MANY_LINE)).toBeGreaterThan(0);
});

test("afterMarkReadAndAHiddenPageTheStreamHoldsNoPositronText", async ({ page, profile }, info) => {
  test.setTimeout(POSITRON_TEST_MS);
  const seen = watch(profile.context);
  const id = ask();
  // Mark read is held for the test's hold, so that the strip still stands, with its Undo, once the page was hidden.
  await openStream(page, HOLD_S);
  const row = rowOf(page, id), title = row.getByTestId("row-title"), line = page.getByTestId("strip-line"), cover = page.getByTestId("cover");
  await onScreen(row);
  await textHasCome(page, row);

  // The row is marked read from the list, with its text on it: by its own button under a pointer that hovers, and
  // on a phone by the button that a swipe from its trailing edge leaves. The row goes, and the strip names its session.
  if (info.project.name.endsWith("-phone")) {
    await waitedOut(page, LIST_SETTLE_MS);
    const box = await row.boundingBox();
    if (box === null) throw new Error("the row to swipe is not drawn");
    const lift = await swipe(row, box.x + box.width - 40, -(SWIPE_BUTTON_PX + PAST_A_BUTTON_PX));
    await expect(row).toHaveAttribute("data-swiping", "true");
    await lift();
    await row.locator('[data-testid="swipe-action"][data-action="read"]').click();
  } else {
    await row.hover();
    await rowButton(row, "read").click();
  }
  await expect(line).toHaveText(MARKED_READ);
  await expect(row).toHaveCount(0);
  await expect.poll(() => itemWrites(seen)).toEqual(["/v1/items/" + id + "/read"]);

  // Hidden, the page is covered, and the strip's line names `Positron item` where it named the session. No word of
  // the question, of its options or of its session is drawn anywhere on the stream's screen, in a text or in an
  // attribute, nor kept; and a hidden page asks for no text.
  const reads = await holdBack(page, rowReads);
  await setVisibility(page, "hidden");
  await expect(cover).toBeVisible();
  await expect(line).toHaveText(MARKED_READ_WITHHELD);
  const hidden = await drawn(page), kept = await dump(page);
  for (const text of WORDS) expect(hidden.includes(text), "what the hidden page draws holds: " + text).toBe(false);
  for (const text of [...WORDS, ...linesOf(paneText("dev-positron"))]) expect(kept.includes(text), "what the page keeps holds: " + text).toBe(false);
  expect(reads.asked(), "a hidden page asks for no text").toBe(0);

  // Shown again, the line stays as the purge left it, and the screen draws no such word while no text has been read again.
  await setVisibility(page, "visible");
  await expect(cover).toBeHidden();
  await live(page);
  await expect(line).toHaveText(MARKED_READ_WITHHELD);
  // The Mark read is undone inside its hold: the row is back as a Positron item's, with no line of its question.
  await expect.poll(() => seen.responses("POST", "/v1/items/" + id + "/read").length, { timeout: WRITE_WAIT_MS }).toBe(1);
  const hold = member(seen.responses("POST", "/v1/items/" + id + "/read")[0]?.json, "hold_id");
  await page.getByTestId("strip-undo").click();
  await expect(row).toBeVisible({ timeout: WRITE_WAIT_MS });
  await expect.poll(() => seen.responses("DELETE", "/v1/holds/" + String(hold)), { timeout: WRITE_WAIT_MS })
    .toEqual([{ status: 200, json: expect.objectContaining({ state: "cancelled", target: id }) }]);
  await expect(title).toHaveText(POSITRON_ITEM);
  await expect(row.getByTestId("row-line")).toHaveCount(0);
  const shown = await drawn(page);
  for (const text of WORDS) expect(shown.includes(text), "what the page draws before its text is read again holds: " + text).toBe(false);

  // Its text is read again, and the question is answered as it then reads.
  await expect.poll(reads.asked, { message: "the rows ask for their text again", timeout: LIVE_WAIT_MS }).toBeGreaterThan(0);
  reads.letGo();
  await expect(title).toHaveText("dev-positron", { timeout: TEXT_WAIT_MS });
  await open(page, row);
  await answeredOnScreen(page, seen, id);
});

// Case 34 of the reviews' list (C1.6; the design, section 8: `ItemOver` of src/core/item/over.ts, which lets go of a
// Positron item's sheet at each purge, and the flow's `forgetPositronDrafts`, after which the next sheet opens on
// nothing). A sheet's text is the page's own memory, and of a Positron item no store keeps a word that John typed:
// at a purge the sheet goes with what stands in its field, and the draft that the flow kept of it goes too. The
// fleet gives no Positron item a Reply: a declared question has none (C8.12), and its one Positron session asks in
// prose. So the declared question, read whole, is served with a router's Reply beside what hera said of it, which
// changes nothing that a digest covers (C5.1): the page offers Reply, and its text sheet opens. Nothing is sent
// from it, and the question is answered by its option at the end, as hera holds it.
//
// The page hidden: no sheet stands under the cover or after it, no field holds the words and nothing the page
// keeps does, and the Reply opened again once the item's text is back holds nothing. Then ten idle minutes by the
// page's clock, the words typed again and the sheet open: the sheet is gone and no field holds the words, and the
// page asked hera for nothing meanwhile, of the item or of any other; and with the clock the machine's again,
// John's next press brings the item's text back, and the Reply opened again holds nothing. While the clock stands
// ten minutes on, each read of an item whole would be answered by the test, and nothing of the page's reaches hera
// (wholeReadsAsHeraServed). On a device of the test's own, whose clock is the test's.
test("aPositronReplysTextIsGoneAfterAHiddenPageAndAfterTheIdlePurge", async ({ fresh }) => {
  test.setTimeout(POSITRON_TEST_MS);
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  const id = ask();
  const { page, seen } = await ownDevice(fresh, 0);
  const row = rowOf(page, id), item = page.getByTestId("item"), cover = page.getByTestId("cover"), loading = page.getByTestId("bar-loading");
  const reply = page.getByTestId("escape-reply"), sheet = page.getByTestId("sheet"), field = page.getByTestId("sheet-text");
  // The Reply opened by hand: its text sheet, whose field holds nothing.
  const opensOnNothing = async (when: string): Promise<void> => {
    await reply.click();
    await expect(sheet).toHaveAttribute("data-sheet", "reply");
    await expect(field, "the Reply's field, " + when).toHaveValue("");
  };
  // The declared question, read whole, with a router's Reply beside what hera said of it; what is given back ends that.
  const withAReply = (): Promise<() => Promise<void>> => alter(page, ASK_READS, (answer) => {
    const served = member(answer, "item");
    return member(served, "id") === id ? withItem(answer, { escapes: { ...objectOf(member(served, "escapes")), reply: A_REPLY } }) : answer;
  });
  let end = await withAReply();
  try {
    await onScreen(row);
    await textHasCome(page, row);
    await open(page, row);
    await expect(item).toHaveAttribute("data-positron", "true");
    await expect(page.getByTestId("panel-question")).toHaveText(ASK);
    await opensOnNothing("opened first");
    await field.fill(NEVER_SENT);
    await expect(field).toHaveValue(NEVER_SENT);

    // Hidden, the page is covered: no sheet stands under the cover, no field holds the words, and nothing the page keeps does.
    await setVisibility(page, "hidden");
    await expect(cover).toBeVisible();
    await expect(sheet, "no sheet stands under the cover").toHaveCount(0);
    await expect(loading).toHaveText(POSITRON_ITEM);
    expect(await aFieldHolds(page, NEVER_SENT), "a field of the hidden page holds the words typed into the Reply").toBe(false);
    expect((await dump(page)).includes(NEVER_SENT), "what the page keeps holds the words typed into the Reply").toBe(false);
    // Shown again, no sheet opens by itself; and once the item's text is back, the Reply opened by hand holds nothing.
    await setVisibility(page, "visible");
    await expect(cover).toBeHidden();
    await live(page);
    await expect(item).toHaveAttribute("data-bar", "options", { timeout: TEXT_WAIT_MS });
    await page.waitForTimeout(HAND_MS);
    await expect(sheet, "shown again, no sheet opens by itself").toHaveCount(0);
    expect(await aFieldHolds(page, NEVER_SENT), "a field of the page shown again holds the words typed into the Reply").toBe(false);
    await opensOnNothing("after the page was hidden");

    // The words typed again, and ten idle minutes by the page's clock: the sheet is gone, no field holds the words, and the page asked for nothing.
    await field.fill(NEVER_SENT);
    await expect(field).toHaveValue(NEVER_SENT);
    // The pass has an item next, read whole too, as case 37's has: so the purge takes two whole copies, and the idle page has what it could ask for.
    await expect.poll(() => nextInPass(seen, "/v1/items/" + id), "the item next in the pass, read whole").toBeDefined();
    const wholeReads = (): string[] => seen.paths("GET").filter((path) => WHOLE_READ.test(path));
    await expect.poll(() => wholeReads().every((path) => seen.responses("GET", path).length > 0), "hera's answers to the reads of an item whole").toBe(true);
    await stopClock(page);
    await end();
    const before = asked(seen), endServed = await wholeReadsAsHeraServed(page, seen);
    try {
      await tenIdleMinutes(page, item);
      await expect(sheet, "no sheet stands on an idle page").toHaveCount(0);
      await expect(loading).toHaveText(POSITRON_ITEM);
      expect(await aFieldHolds(page, NEVER_SENT), "a field of the idle page holds the words typed into the Reply").toBe(false);
      await page.waitForTimeout(NOTHING_ASKED_MS);
      expect(askedSince(before, asked(seen)), "what an idle page asked").toEqual([]);
    } finally {
      await endServed();
    }

    // The clock the machine's again, John's next press brings the item's text back, and the Reply opened by hand holds nothing.
    await clockAsTheMachines(page);
    end = await withAReply();
    await loading.click();
    await expect(item).toHaveAttribute("data-bar", "options", { timeout: TEXT_WAIT_MS });
    await opensOnNothing("after the idle purge");
    await page.getByTestId("sheet-cancel").click();
    await expect(sheet).toHaveCount(0);
    expect(itemWrites(seen), "nothing was written to any item").toEqual([]);
    expect((await dump(page)).includes(NEVER_SENT), "what the page keeps holds the words typed into the Reply").toBe(false);
  } finally {
    await end();
  }
  await answeredOnScreen(page, seen, id);
});

// Case 37 of the reviews' list (the screens' review, N16, ruling Q23; the design, section 8: `itemKey` of
// src/ui/keys.ts, to which every key is John's input first, and `touched` of src/core/item/screenModel.ts). After
// ten idle minutes the Positron text goes, and the page may hold it again from John's next key or press. The
// session hears every key by itself, and reads nothing of an item for it: the item's model hears the session's
// sign that the page may show text again and looks again at once (the fix wave's Task 53), and the item's screen
// tells its model of the key besides, which then finds nothing more to ask. So a key alone, with no press and no
// tick between, brings the text back, by one read of the item.
//
// The ten minutes are the page's clock's (tenIdleMinutes), and what the page signs under that clock hera refuses
// (the parity plan's decision 12): so each read of an item whole is answered by the test, with the body that hera
// served for that read before the clock was moved (wholeReadsAsHeraServed), and the touch that the page reports
// of the key is answered by the test as hera answers one. The purge, and that the page asks, are the page's own.
// The key is R: the item's Reply, which a declared question has none of, so that the key does nothing but be a
// key. The idle page draws no word of the item, in a text or in an attribute, and asks nothing: not the item
// whole, not the rows' text, and not the item next in its pass, whose whole copy the purge took with the item's
// own. And the one key is one read of the item, and its question and its options on screen; the same key reads
// the item next in the pass once (nextInPass) and the rows' text once, and the page reports its touch. The clock
// is then the machine's again, and the question is answered by its option, as hera holds it. In the desktop
// projects, on a device of the test's own, whose clock is the test's.
test("afterTheIdlePurgeAKeyAloneBringsAPositronItemsTextBack", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a keyboard");
  test.setTimeout(POSITRON_TEST_MS);
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  const id = ask();
  const { page, seen } = await ownDevice(fresh, 0);
  const row = rowOf(page, id), item = page.getByTestId("item"), question = page.getByTestId("panel-question"), options = page.getByTestId("option");
  const whole = "/v1/items/" + id;
  await onScreen(row);
  await textHasCome(page, row);
  await open(page, row);
  await expect(question).toHaveText(ASK);
  await expect(options).toHaveCount(2);
  // The pass has an item next, read whole too: so the purge takes two whole copies, and an idle page has what it could ask for.
  await expect.poll(() => nextInPass(seen, whole), "the item next in the pass, read whole").toBeDefined();
  // Every read of an item whole has its answer by now: the item's own, and those of the items its pass draws beside it.
  const wholeReads = (): string[] => seen.paths("GET").filter((path) => WHOLE_READ.test(path));
  await expect.poll(() => wholeReads().every((path) => seen.responses("GET", path).length > 0), "hera's answers to the reads of an item whole").toBe(true);
  expect(wholeReads(), "the item was read whole").toContain(whole);

  // The page's clock stands from here on, and nothing of the page's reaches hera until it is the machine's again.
  await stopClock(page);
  const endServed = await wholeReadsAsHeraServed(page, seen), endTouches = await touchesTaken(page), beside = nextInPass(seen, whole);
  const endRows = await rowReadsAsHeraServed(page, seen);
  try {
    // Ten idle minutes by the page's clock: the screen reads `Positron item`, the page draws no word of the item, and asks nothing.
    const before = asked(seen);
    await tenIdleMinutes(page, item);
    await expect(page.getByTestId("bar-loading")).toHaveText(POSITRON_ITEM);
    await expect(question).toHaveCount(0);
    await expect(options).toHaveCount(0);
    await expect(page).toHaveTitle(POSITRON_ITEM);
    const purged = await drawn(page);
    for (const text of WORDS) expect(purged.includes(text), "what the idle page draws holds: " + text).toBe(false);
    await page.waitForTimeout(NOTHING_ASKED_MS);
    const idle = asked(seen);
    expect(askedSince(before, idle), "what an idle page asked").toEqual([]);

    // One key, and nothing else: one read of the item, which the test answers as hera did, and the item's text on screen.
    await page.keyboard.press("r");
    await letPass(page, FRAMES_MS);
    await expect(item).toHaveAttribute("data-bar", "options", { timeout: TEXT_WAIT_MS });
    await expect(question).toHaveText(ASK);
    await expect(options).toHaveCount(2);
    await expect(page.getByTestId("sheet"), "R opens no sheet on an item that has no Reply").toHaveCount(0);
    await page.waitForTimeout(NOTHING_ASKED_MS);
    const forTheKey = askedSince(idle, asked(seen));
    expect(forTheKey.filter((one) => one === "GET " + whole), "the requests for the item that the one key brought").toEqual(["GET " + whole]);
    // And with them the rows' text, once: the page may hold text again, and asks for what its rows lost at the purge
    // without waiting for a tick (2026-11-30), which the test answers as hera did.
    expect(forTheKey, "all that the page asked for the one key: the item, the item next in its pass, its rows' text, and the touch it reports")
      .toEqual(["GET " + ROW_READS, "GET " + whole, "GET " + String(beside), "POST /v1/presence"].sort());
  } finally {
    await endServed();
    await endTouches();
    await endRows();
  }

  // The clock the machine's again, the question is answered as it reads, and hera takes the answer.
  await clockAsTheMachines(page);
  await answeredOnScreen(page, seen, id);
});

test("aPositronSessionsDetailAndPaneLeaveNothingBehind", async ({ page }) => {
  test.setTimeout(POSITRON_TEST_MS);
  const seen = paneRequests(page);
  await openFleet(page);
  const id = await openSession(page, "dev-positron");
  const detail = page.getByTestId("session-detail"), response = page.getByTestId("last-response"), cover = page.getByTestId("cover");
  const pane = page.getByTestId("pane"), text = page.getByTestId("pane-text");

  // The detail is titled `Positron item`, and shows the session's last response: the head of its first block is kept.
  await expect(page).toHaveTitle(POSITRON_ITEM);
  await expect(response).not.toBeEmpty({ timeout: LIVE_WAIT_MS });
  const said = (await response.evaluate(firstBlock)).slice(0, SAID_HEAD);
  expect(said, "the head of the last response").toMatch(/\S/);

  // Its pane shows the session's text: every line of it that says something is kept, as the page drew it, without
  // what the pane's program draws before a line.
  await detail.getByTestId("detail-pane").click();
  await expect(pane).toHaveAttribute("data-session", id);
  await expect(pane).toHaveAttribute("data-turn", "reading");
  await expect(text).toHaveText(/[\p{L}\p{Nd}]/u);
  const lines = linesOf((await text.textContent()) ?? "").map((line) => line.replace(PANE_PREFIX, "")).filter((line) => line.length >= LONG_TEXT);
  expect(lines.length, "the lines of the pane that say something").toBeGreaterThanOrEqual(1);
  await expect(page).toHaveTitle(POSITRON_ITEM);
  // The entry's state is the session's id and the client's own word, and every string in it has a form of C0.5's or is that word.
  const state: unknown = await page.evaluate((): unknown => history.state);
  expect(state).toEqual({ v: 1, session_id: id, view: "pane" });
  for (const held of stringsOf(state)) expect(isSessionId(held) || held === "pane", "a string of the history's state: " + held).toBe(true);

  // A reload on the pane: the screen is titled `Positron item` before any text shows.
  const paneReads = await holdBack(page, (url) => url.pathname === "/v1/sessions/" + id + "/pane");
  await paced(page);
  await page.reload();
  await expect(pane).toHaveAttribute("data-session", id, { timeout: LIVE_WAIT_MS });
  await expect(page).toHaveTitle(POSITRON_ITEM);
  await expect.poll(paneReads.asked, { message: "the pane is asked for again", timeout: LIVE_WAIT_MS }).toBeGreaterThan(0);
  await expect(text).toHaveCount(0);
  await expect(page).toHaveTitle(POSITRON_ITEM);
  // The read, held back here for the title's sake alone, is let through as it stands: the page just loaded asked
  // for its pane no sooner than a hand-over after its lease was made (src/core/side/paneLease.ts), so hera serves it.
  paneReads.letGo();
  await expect(text).toContainText(lines[0] ?? "", { timeout: TEXT_WAIT_MS });

  // Nothing the page keeps holds the session's title, a word of its last response or a line of its pane, under the Fleet's own address.
  const kept = await dump(page);
  const parsed: unknown = JSON.parse(kept), strings = stringsOf(parsed);
  expect(kept.includes("dev-positron"), "what the page keeps holds the session's title").toBe(false);
  expect(keeps(kept, strings, said), "what the page keeps holds the last response's head: " + said).toBe(false);
  for (const line of lines) expect(keeps(kept, strings, line), "what the page keeps holds the pane's line: " + line).toBe(false);
  expect(member(parsed, "title")).toBe(POSITRON_ITEM);
  expect(new URL(String(member(parsed, "href"))).pathname).toBe("/fleet");
  expect(member(parsed, "state")).toEqual({ v: 1, session_id: id, view: "pane" });

  // Hidden, the page is covered and the pane's text is gone; shown again, the view passes through `away` to `reading`, the text fetched anew.
  await page.evaluate(noteTurns, TURNS);
  const before = seen.times.length;
  await setVisibility(page, "hidden");
  await expect(cover).toBeVisible();
  await expect(text).toHaveCount(0);
  await setVisibility(page, "visible");
  await expect(cover).toBeHidden();
  await expect(pane).toHaveAttribute("data-turn", "reading", { timeout: TURN_WAIT_MS });
  await expect(text).toContainText(lines[0] ?? "", { timeout: TEXT_WAIT_MS });
  expect(await page.evaluate((name): unknown => Reflect.get(window, name), TURNS), "whose turn the pane's screen said it was").toEqual(["reading", "away", "reading"]);
  expect(seen.times.length, "the reads of the pane, with the one made at the return").toBeGreaterThan(before);

  // Back to the detail, hidden again and shown: the last response is absent until the detail is read again.
  await page.getByTestId("pane-back").click();
  await expect(pane).toHaveCount(0);
  await expect(detail).toHaveAttribute("data-session", id);
  await expect(response).not.toBeEmpty({ timeout: LIVE_WAIT_MS });
  const detailReads = await holdBack(page, (url) => url.pathname === "/v1/sessions/" + id);
  await setVisibility(page, "hidden");
  await expect(cover).toBeVisible();
  await expect(response).toHaveCount(0);
  const hidden = detailReads.asked();
  await setVisibility(page, "visible");
  await expect(cover).toBeHidden();
  await expect.poll(detailReads.asked, { message: "the detail is asked for again", timeout: LIVE_WAIT_MS }).toBeGreaterThan(hidden);
  await expect(response).toHaveCount(0);
  await expect(page).toHaveTitle(POSITRON_ITEM);
  detailReads.letGo();
  await expect(response).not.toBeEmpty({ timeout: TEXT_WAIT_MS });
  expect((await response.evaluate(firstBlock)).slice(0, SAID_HEAD)).toBe(said);
  // The pane was read afresh three times, at its opening, after the reload and at the page's return, each no
  // sooner than a hand-over after the tab last let the pane go or was loaded: hera served every read of it.
  expect(seen.statuses.filter((status) => status !== 200), "the reads of the pane that hera did not serve").toEqual([]);
});
