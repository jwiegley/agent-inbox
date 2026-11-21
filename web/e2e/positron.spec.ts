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
// last test of this file. A Positron chat has a spec of its own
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
import type { Locator, Page } from "@playwright/test";
import { PANE_HANDOVER_MS } from "../src/core/side/paneLease";
import { SWIPE_BUTTON_PX } from "../src/core/stream/swipe";
import { isItemId, isSessionId } from "../src/core/wire/ids";
import { expect, LIVE_WAIT_MS, paced, test } from "./fixtures";
import { readEnv } from "./support/env";
import { declare, paneText, scan } from "./support/fleet";
import { openFleet, openSession, paneRequests } from "./support/fleetPage";
import {
  answersOf, dump, goOffline, goOnline, HOLD_S, itemWrites, LIST_SETTLE_MS, live, member, open, openStream, option, outbox, RECORDED_WAIT_MS, ROW_WAIT_MS,
  rowButton, rowOf, setVisibility, takeCutLines, waitedOut, watch, WRITE_WAIT_MS,
} from "./support/page";
import type { Watched } from "./support/page";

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
  // what the pane's program draws before a line. It is the test's first pane, on a page that cannot know when the
  // page of a test before it last read one: hera's second for a device's captures is let pass first.
  await page.waitForTimeout(PANE_HANDOVER_MS);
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
  // The page just loaded cannot know when the page before the reload last read the pane, and asked at once: its
  // read, held back here, is let through once hera's second for a device's captures has passed.
  await page.waitForTimeout(PANE_HANDOVER_MS);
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
  // The pane was read afresh three times, at its opening, after the reload and at the page's return, where the
  // tab that had let the pane go waited the hand-over's second: hera served every read of it.
  expect(seen.statuses.filter((status) => status !== 200), "the reads of the pane that hera did not serve").toEqual([]);
});
