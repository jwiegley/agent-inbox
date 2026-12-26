// The runbook's rows for the stream (the native app's runbook (tag
// native-final): "Task 40's steps", step 1, and the rows of "What fixture
// mode cannot run" that step 1 owed), against the fixture fleet, in both engines: the fixture stream after
// pairing; arrivals that come at the list's end while a pointer is down, and
// while the list is scrolled; a row kept
// to read why its item left; the filter's bar; a row's own buttons and its
// menu; the swipe and its guards; and the stream's keys. web/README.md, "The
// W2 runbook rows", names the row each test stands for. And the list's
// stillness, which keeps a press from answering a question other than the
// one John saw (S5.7; the design, 7.6 and section 8): a second press on the
// row that moved up, a row whose words changed under a pointer, a Positron
// row whose answers come where the row under it stood, and that row where
// it comes to stand (J82), a row that slid under the
// pointer as the list's last row left (the ruling Q8b), and a Return held on
// More (web/README.md, "The waits a spec respects"). And that nothing over
// the list moves a row under a finger or a pointer (the ruling Q25): the
// undo strip's coming, its changes and its going, and the notice line's.
// And what the parity pass's Task 18 owed: a press aimed at the strip's Undo
// as the hold ends, and a press on the notice where it stands over a row,
// each of which reaches no row; and a row that K brings into view from
// above, which stands clear of its run's heading. And what its Task 31
// built, case 10 of the reviews' list: under what stands over the list, a
// row's menu, the filter's panel or the review of the answers not sent, no
// key answers the selected row or marks it read. And its Task 32: what cases
// 18 and 20 still owed, a digit after a row changed and inside the wait of a
// Positron row's answers; case 21, a row's controls waiting while a write of
// the row is on its way to hera; case 22, a row answered from its menu and
// refused, which comes back with no menu open; and case 23, a lift that the
// page never hears, the browser's own menu's and a blurred window's, which
// leaves the list holding nothing. And its Task 33: a row of an item that
// the pass has left behind, which opens that item again in an entry of its
// own, and Open pane of a row's menu, once and a second time, which is one
// entry, and the row of the item under its own pane, which is the way back
// to it (cases 29 and 30); the cover of a hidden page, which shuts the review
// and the phone's filter for good, and under which the list's own panels
// stay (case 33; an item's sheets are item.spec.ts's); and, on a phone, the
// place John comes back to from the thirtieth row of a host's group, which
// is opened again, the row in view and selected until the next touch (case
// 36). And the fix wave's Task 54: the row of the item under its own pane,
// pressed where the pass has moved on beneath that pane, which shows its
// item at the first press; and the title, which names no count at any change
// of the page as the pass moves to a Positron item.
//
// The run has one fleet, which the four projects use one after another, and
// a question that one test answered stays answered. So each test that needs
// a question asks for it first (`openForm`), and ends with its own write
// settled: undone inside its hold, or applied.
import type { Locator, Page, Route } from "@playwright/test";
import * as L from "../src/core/lines";
import { fixture } from "../test/support/node";
import { expect, LIVE_WAIT_MS, NOT_FOUND_LINE, paced, pairIn, takeLines, test, UNAVAILABLE_LINE } from "./fixtures";
import { CONFLICT_LINE, digestOf, objectOf, underTheTitle } from "./support/digest";
import { readEnv } from "./support/env";
import {
  answerDialogInThePane, answerMenuInThePane, declare, fleet, later, MENU_OPEN, openForm, paneHolds, paneKeys, paneText, scan, STEWARD_QUESTION, STRICT,
  STRICT_TAKEN, typedIn, typedOnce,
} from "./support/fleet";
import { SESSION_ID, TOO_MANY_LINE } from "./support/fleetPage";
import { OUTCOME_MS } from "../src/core/item/strip";
import { resetBreaker, uniqueName } from "./support/gateway";
import {
  ACT_WAIT_MS, alter, answeredLongAgo, answersOf, backToTheStream, buttonAt, CHANGED_SETTLE_MS, FRAMES_MS, goOnline, HAND_MS, HOLD_S, holdPointer, itemWrites, join,
  letPass, LIST_SETTLE_MS, live, longStream, member, middleOf, noticeSaid, onlyQuestions, open, openByLink, openItem, openStream, option, outbox, pressAtRest, question, RECORDED, RECORDED_WAIT_MS,
  ROW_START,
  ROW_WAIT_MS, rowButton, rowOf, SECOND_WORD_MS, SETTLE_MS, setVisibility, standInClipboard, stopClock, swipe, SWIPE_FINGER, takeCutLines, takeSelectReports, waitedOut, watch,
  WRITE_WAIT_MS,
} from "./support/page";
import { cancelled, dump, openListAnew, sectionOf } from "./support/page";
import { chatRow, ownDevice } from "./support/chat";
import { holdBack, refuse } from "./support/parity";
import { placeFrames, watchPlace, watchPlaceFromLoad } from "./support/placed";

// In the page: every state of the row of the item `id` from now on, in
// order, each as `<data-swiping>||<its line>`, and `gone` while the list
// holds no row of it.
async function recordRow(page: Page, id: string): Promise<() => Promise<string[]>> {
  await page.evaluate((item) => {
    const seen: string[] = [];
    Reflect.set(window, "e2eRowStates", seen);
    const list = document.querySelector('[data-testid="stream"]');
    if (list === null) throw new Error("the stream is not drawn");
    const note = (): void => {
      const row = [...list.querySelectorAll('[data-testid="row"]')].find((one) => one.getAttribute("data-item") === item);
      const state = row === undefined ? "gone"
        : [row.getAttribute("data-swiping") ?? "", row.getAttribute("data-departing") ?? "", row.querySelector('[data-testid="row-line"]')?.textContent ?? ""].join("|");
      if (seen.at(-1) !== state) seen.push(state);
    };
    new MutationObserver(note).observe(list, { subtree: true, childList: true, attributes: true, characterData: true });
    note();
  }, id);
  return () => page.evaluate(() => {
    const seen: unknown = Reflect.get(window, "e2eRowStates");
    return Array.isArray(seen) ? seen.map(String) : [];
  });
}

// How long a test looks for a request that must not have gone.
const NOTHING_SENT_MS = 1_500;
// A test of the list's stillness pairs a profile of its own, whose clock it stops, and waits for the fleet's questions.
const STILLNESS_TEST_MS = 240_000;
// How long after a row came up under his pointer John's next press comes, his hand still, as he answers row after row: past the row's settle time
// (LIST_SETTLE_MS), and inside the rest time that holds a row another hand brought there (REST_MS of stillness.ts, 600 ms).
const STILL_HAND_MS = 400;
// The options of a routine poll that a test declares, and what a session's pane shows once it has taken the first.
const KEEP_OR_NOT: readonly string[] = ["--option", "A|Keep", "--option", "B|Let go"];
const KEPT = "> Keep";
// A row's own button as it is drawn while its row's writes wait, and once they wait no more.
const WAITING = { disabled: true, busy: "true" }, LIVE = { disabled: false, busy: null };
// The title of dev-menu's asker in the version that hera does not hold.
const LATER = "dev-menu (later)";
// The least height a test gives its window while it makes the list longer than its scroller.
const LEAST_WINDOW_PX = 240;
// The most turns of the wheel a test makes to bring such a list to its top, and how long the list must stand
// where it is after a turn to be read as still.
const WHEEL_TURNS_MOST = 8;
const WHEEL_STILL_MS = 250;
// A tag that names no item, and the line the page then shows.
const NO_SUCH_TAG = "0000000000000000";
const NO_ITEM_LINE = "No item for that link.";
// How often the notice's case stages its link again where the fleet changed the list's rows while it measured.
const NOTICE_TURNS = 3;
// Every sync of the page, and every opening of its stream.
const SYNCS = "**/v1/sync*";
const STREAMS = "**/v1/stream*";
// Four hosts out of reach, as a sync's counts name them (three were no longer than a phone's list is wide once the Agenda look set the heading's
// name at a row's size), and for how many seconds the scanner is then said to have been silent.
// A host out of reach whose name alone is longer than a phone's list is wide: the heading names it (S5.3).
const HOST_DOWN = "dev-host-whose-name-is-longer-than-a-phone-is-wide";
const SILENT_S = 720;

// The path of the write `verb` of the item `id`.
function write(id: string, verb: string): string {
  return "/v1/items/" + id + "/" + verb;
}

// A key held down on the control that has the focus: its first press; then, once `taken` has the focus, which that
// press moves there after the next frame, the keyboard's repeats, two here; and the key let go. So every repeat
// lands on what took the focus, and a repeat that got through would press it.
async function held(page: Page, key: string, taken: Locator): Promise<void> {
  await page.keyboard.down(key);
  await expect(taken).toBeFocused();
  await page.keyboard.down(key);
  await page.keyboard.down(key);
  await page.keyboard.up(key);
}

// The scroller of the stream's list.
function scrollerOf(page: Page): Locator {
  return page.getByTestId("stream").locator("xpath=ancestor::*[contains(concat(' ', normalize-space(@class), ' '), ' scroll ')][1]");
}

// The list's scroller brought to its end: by how far it is scrolled there.
function toTheListsEnd(page: Page): Promise<number> {
  return scrollerOf(page).evaluate((one) => {
    one.scrollTop = one.scrollHeight;
    return one.scrollTop;
  });
}

// The window made so short that the list is longer than its scroller by the height of `last`, its last row, and a
// little more: the scroller, at its end, then comes back by that row's whole height once the row leaves.
async function shortenedToScrollPast(page: Page, last: Locator): Promise<void> {
  const scroller = scrollerOf(page);
  for (let turn = 0; turn < 3; turn += 1) {
    const row = await last.boundingBox(), frame = await scroller.boundingBox(), size = page.viewportSize();
    if (row === null || frame === null || size === null) throw new Error("the list is not drawn");
    const { top, client } = await scroller.evaluate((one) => ({ top: one.scrollTop, client: one.clientHeight }));
    // What the list still lacks: its end stands at the last row's, or below it.
    const lacks = Math.ceil(row.height) + 8 - (row.y + row.height - frame.y + top - client);
    if (lacks <= 0) return;
    if (size.height - lacks < LEAST_WINDOW_PX) throw new Error("the list is too short to be scrolled by its last row in a window of " + String(LEAST_WINDOW_PX) + " px: " + JSON.stringify({ row, frame, size, top, client }));
    const height = Math.floor(size.height - lacks);
    await page.setViewportSize({ width: size.width, height });
    // The page has the window's new height, and the list's scroller has followed it, before the list is measured
    // again: the page takes its own height at the window's `resize` event (src/ui/viewport.ts), which comes a frame
    // after the window's number has changed, so a measurement made at once can read the scroller as it was.
    await expect.poll(() => page.evaluate(() => window.innerHeight)).toBe(height);
    await expect.poll(() => scroller.evaluate((one) => one.clientHeight), "the scroller of a shorter window").toBeLessThan(client);
  }
}

// What stands in the page at one moment, for the cases that hold the rows still whatever line comes and goes in the foot band.
interface Stood {
  // The undo strip: `E` while it holds nothing, `U` its line with Undo, `B` the bar of the hold besides, `L` its line alone.
  strip: "E" | "U" | "B" | "L";
  // How tall the strip is drawn and where its foot stands in the window; and the foot band it stands in (J95), the room it keeps, which
  // is its height, and where its top stands in the window: in CSS pixels.
  stripHeight: number;
  stripFoot: number;
  footRoom: number;
  bandTop: number;
  // The page's notice line's words, and how tall it is drawn.
  notice: string;
  noticeHeight: number;
  // How far the list's scroller is scrolled.
  scrolled: number;
  // Where the top of each row of the list stands in the window, by its item's id; and, under `tools`, the filter's button.
  rows: Record<string, number>;
  // The same for the options of the item's screen, by their keys; and, under `panel` and `question`, the item's panel and its question.
  options: Record<string, number>;
  // The list as it is made up: its rows' ids in their order, each with its height.
  made: string;
  // The rows that the strip or the notice stands over, in part or whole, which since J95 is none; and, of them, each whose
  // covered part a press still reaches, or one of whose own buttons it does, as `<id>/<data-action>`.
  under: string[];
  reached: string[];
}

// Every state of the page from now on, as `Stood`, in order: one is read after each change of the document, and
// kept where it differs from the one before. `all` reads once more and gives them all; and nothing is read while
// `pause` has said so, for a test that moves the list itself and puts it back.
interface Watching { all: () => Promise<Stood[]>; pause: (on: boolean) => Promise<void> }
async function watchWhatStands(page: Page): Promise<Watching> {
  const held = await page.evaluateHandle(() => {
    const seen: Stood[] = [], state = { paused: false };
    const read = (): Stood => {
      const strip = document.querySelector('[data-testid="strip"]'), notice = document.querySelector('[data-testid="stream-line"]');
      const band = document.querySelector('[data-testid="foot-band"]');
      const scroller = document.querySelector('[data-testid="stream"]')?.closest(".scroll") ?? null;
      const line = strip?.querySelector('[data-testid="strip-line"]') ?? null, undo = strip?.querySelector('[data-testid="strip-undo"]') ?? null;
      const bar = strip?.querySelector("progress") ?? null;
      const rows: Record<string, number> = {}, options: Record<string, number> = {}, under: string[] = [], reached: string[] = [], made: string[] = [];
      const tools = document.querySelector('[data-testid="filter-open"]');
      if (tools !== null) rows["tools"] = tools.getBoundingClientRect().top;
      for (const option of document.querySelectorAll('[data-testid="option"]')) options[option.getAttribute("data-key") ?? ""] = option.getBoundingClientRect().top;
      // The pinned panel, and the question where the panel says it, above a risky item's buttons (`panel-asked`). The question that heads an
      // item's screen is no part of the panel since the owner's ruling of 2026-11-30: it scrolls, and comes down with the item's header and
      // context when the strip takes its room over the detail's scroller, as those always did. It is no target of a press.
      for (const part of ["panel", "panel-asked"]) {
        const found = document.querySelector('[data-testid="' + part + '"]');
        if (found !== null) options[part === "panel" ? part : "question"] = found.getBoundingClientRect().top;
      }
      // What is laid over the list: each as its box, where it is drawn with any height.
      const over = [strip, notice].filter((one) => one !== null).filter((one) => one.getBoundingClientRect().height > 0);
      // Whether a press at the middle of what `over` covers of `box` reaches `control`: null where it covers nothing of it. A row is
      // drawn only inside its scroller's box: what of it lies outside, scrolled past the scroller's foot, is covered by nothing.
      const clip = scroller?.getBoundingClientRect() ?? null;
      const reaches = (cover: Element, control: Element): boolean | null => {
        const a = cover.getBoundingClientRect(), b = control.getBoundingClientRect();
        const left = Math.max(a.left, b.left), right = Math.min(a.right, b.right);
        const top = Math.max(a.top, b.top, clip?.top ?? -Infinity), bottom = Math.min(a.bottom, b.bottom, clip?.bottom ?? Infinity);
        if (right - left < 1 || bottom - top < 1) return null;
        const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
        return hit !== null && control.contains(hit);
      };
      // How far under its place a row is drawn while the list closes up after a row that left by his own press (J114, src/ui/look/slide.ts): the
      // slide's transform, on the row or on a block of the list it stands in, which is no place of the row's. What is kept here is where each row
      // is laid out at each change of the document; the slide's own frames are read in polish.spec.ts (theRowsUnderARowHeAnsweredSlideUpAndOnlyThen).
      const slid = (row: Element): number => {
        let by = 0;
        for (let at: Element | null = row; at !== null && at.getAttribute("data-testid") !== "stream"; at = at.parentElement) {
          const drawn = getComputedStyle(at).transform;
          if (drawn !== "none") by += new DOMMatrixReadOnly(drawn).m42;
        }
        return by;
      };
      for (const row of document.querySelectorAll('[data-testid="row"][data-item]')) {
        const id = row.getAttribute("data-item") ?? "", frame = row.getBoundingClientRect();
        rows[id] = frame.top - slid(row);
        made.push(id + " " + String(Math.round(frame.height)));
        for (const cover of over) {
          const whole = reaches(cover, row);
          if (whole === null) continue;
          if (!under.includes(id)) under.push(id);
          if (whole) reached.push(id);
          for (const button of row.querySelectorAll('[data-testid="row-action"]'))
            if (reaches(cover, button) === true) reached.push(id + "/" + (button.getAttribute("data-action") ?? ""));
        }
      }
      return {
        strip: line === null ? "E" : undo === null ? "L" : bar === null ? "U" : "B",
        stripHeight: strip?.getBoundingClientRect().height ?? 0, stripFoot: strip?.getBoundingClientRect().bottom ?? 0,
        footRoom: band?.clientHeight ?? 0, bandTop: band?.getBoundingClientRect().top ?? 0,
        notice: notice?.textContent ?? "", noticeHeight: notice?.getBoundingClientRect().height ?? 0,
        scrolled: scroller?.scrollTop ?? 0, rows, options, made: made.join(", "), under, reached,
      };
    };
    let last = "";
    const note = (): void => {
      if (state.paused) return;
      const one = read(), text = JSON.stringify(one);
      if (text === last) return;
      last = text;
      seen.push(one);
    };
    new MutationObserver(note).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    note();
    return { seen, note, state };
  });
  return {
    all: () => held.evaluate((one) => {
      one.note();
      return one.seen;
    }),
    pause: (on) => held.evaluate((one, paused) => {
      one.state.paused = paused;
    }, on),
  };
}

// How far a row may stand from where it stood and still count as not moved, in CSS pixels.
const STILL_PX = 0.5;

// Where `now` differs from `before` by more than STILL_PX, each as `<name>: <before> -> <now>`, among the names that both hold.
function moved(before: Readonly<Record<string, number>>, now: Readonly<Record<string, number>>): string[] {
  return Object.entries(now).flatMap(([name, at]) => {
    const was = before[name];
    return was === undefined || Math.abs(at - was) <= STILL_PX ? [] : [name + ": " + String(was) + " -> " + String(at)];
  });
}

// The page's stopped clock let run, by the time an outcome is shown for at a time, until the strip holds nothing: the
// session ends a strip whose time has come at its next tick (src/main.tsx).
async function untilTheStripIsEmpty(page: Page): Promise<void> {
  const line = page.getByTestId("strip-line");
  for (let turn = 0; turn < 10 && (await line.count()) > 0; turn += 1) await letPass(page, OUTCOME_MS);
  await expect(line).toHaveCount(0);
}

// The page's stopped clock let run in the same steps until the strip offers its Undo no longer: the hold ended by the page's own tick, with the
// strip's line still standing.
async function untilTheUndoHasGone(page: Page): Promise<void> {
  const undo = page.getByTestId("strip-undo");
  for (let turn = 0; turn < 10 && (await undo.count()) > 0; turn += 1) await letPass(page, OUTCOME_MS);
  await expect(undo).toHaveCount(0);
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("theFixtureStreamShowsAfterPairing", async ({ page }) => {
  await openStream(page);
  const menu = question(page, "dev-menu"), steward = question(page, "dev-steward");
  // A menu that no test has opened yet, once the one before it has left the stream: its row then shows the dot of an item not opened on this device.
  await answerMenuInThePane();
  await expect(menu).toHaveCount(0, { timeout: ROW_WAIT_MS });
  openForm("dev-menu");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  // J91: it came while the list was shown, so it stands at the list's end, under NEW; a list opened anew, by a load of the page, is sorted, and it
  // stands among the questions. (His Refresh sorted the list until J147; there is none now.)
  expect(await sectionOf(menu), "an arrival stands under NEW").toBe("new");
  await openListAnew(page);
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  expect(await sectionOf(menu), "in a list opened anew the question stands among the questions").toBe("questions");
  await expect(menu.getByTestId("row-kind")).toHaveText("POLL");
  await expect(menu.getByTestId("row-host")).toContainText("hera");
  await expect(menu).toHaveAttribute("data-run", "blocking");
  // The fleet's steward asks a question too, and it is no row: nothing a steward or a conductor asks or says is (J125, John's word of 2026-12-03:
  // "Just omit all conductor and steward messages altogether"). Until that day it stood here, a blocking row.
  await expect(steward).toHaveCount(0);
  await expect(page.locator('[data-testid="row"][data-item^="stq:"]')).toHaveCount(0);
  // J82: the questions stand under their own header, which reads the number of its own rows since J126
  // (theSectionsHeadersCountTheirOwnRowsWhateverTheGatewaySends below); a blocking question keeps its run's mark.
  await expect(page.getByTestId("section-questions")).toHaveText(/^QUESTIONS( \d+)?$/);
  await expect(page.locator('[data-testid="section-questions"] + [data-testid="row"]')).toBeVisible();
  // The list is one list, each section's head a row of it over its rows.
  const drawn = await page.locator(".stream-list > .run-head").evaluateAll((all) => all.map((one) => one.getAttribute("data-section") ?? ""));
  expect(drawn, "the sections drawn, each once and in the page's order").toEqual(["questions", "chats", "notices"].filter((section) => drawn.includes(section)));
  // Each section's rows are of its kinds, the newest first (J82, J94).
  const laidOut = await page.locator(".stream-list > .run-head").evaluateAll((all) => all.map((one) => {
    const rows: Element[] = [];
    for (let at = one.nextElementSibling; at !== null && !at.classList.contains("run-head"); at = at.nextElementSibling) if (at.matches('[data-testid="row"]')) rows.push(at);
    return {
      section: one.getAttribute("data-section") ?? "",
      rows: rows.map((row) => ({ kind: row.getAttribute("data-kind") ?? "", at: row.querySelector("time")?.getAttribute("datetime") ?? "" })),
    };
  }));
  for (const { section, rows } of laidOut) {
    for (const row of rows) expect(section === "questions" ? ["poll", "yesno"].includes(row.kind) : section === "chats" ? row.kind === "chat" : !["poll", "yesno", "chat"].includes(row.kind), section + " holds a " + row.kind).toBe(true);
    const times = rows.map((row) => row.at).filter((at) => at !== "");
    expect(times, section + ": the newest first").toEqual([...times].sort().reverse());
  }
  await expect(page.getByTestId("stream-title")).toHaveText(/^Inbox \d+/);
  await expect(page.getByTestId("freshness")).toHaveText(/^Live \u00B7 synced/);
  await expect(page).toHaveTitle(/^\(\d+\) Inbox$/);                                                    // the count first (J224; `Inbox (n)` until then)
  // The dot of an item not opened shows until the item is opened, and is gone after Back.
  await expect(menu.getByTestId("row-dot")).toBeVisible();
  const id = await open(page, menu);
  await page.getByTestId("item-back").click();
  await expect(page.getByTestId("item")).toHaveCount(0);
  await expect(menu).toBeVisible();
  await expect(menu).toHaveAttribute("data-item", id);
  await expect(menu.getByTestId("row-dot")).toHaveCount(0);
});

// J91: nothing holds an arrival, and nothing is put above what is drawn. With a pointer down on the list, dev-menu's
// menu is opened: its row is drawn at the list's end, under NEW, while the pointer is still down. (Until J91 the
// arrival waited behind a pill, S5.7, and was put at the head of its section at the lift.)
test("anArrivalWhileAPointerIsDownComesAtTheEndAndNothingHoldsIt", async ({ page }, info) => {
  // With dev-menu's question answered, the stream holds no card of it.
  await answerMenuInThePane();
  await openStream(page);
  const menu = question(page, "dev-menu");
  await expect(menu).toHaveCount(0, { timeout: ROW_WAIT_MS });
  const lift = await holdPointer(page, page.locator('[data-testid^="section-"]').first(), info.project.name.endsWith("-phone"));
  openForm("dev-menu");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  expect(await sectionOf(menu), "the arrival stands under NEW, the pointer still down").toBe("new");
  expect(await page.getByTestId("row").last().getAttribute("data-item"), "the arrival is the list's last row").toBe(await menu.getAttribute("data-item"));
  await lift();
  await expect(menu).toBeVisible();
  expect(await sectionOf(menu), "the lift moves nothing").toBe("new");
});

// How far the list is scrolled from its top for the case below, in CSS pixels: a few rows of it.
const SCROLLED_PX = 240;

// How far the stream's scroller stands from its top, in CSS pixels; with `to`, once it was scrolled there.
function scrolledFromTop(page: Page, to?: number): Promise<number> {
  return page.getByTestId("stream").evaluate((list, top) => {
    const scroller = list.closest(".scroll");
    if (scroller === null) throw new Error("the stream's list stands in no scroller");
    if (top !== null) scroller.scrollTo({ top });
    return scroller.scrollTop;
  }, to ?? null);
}

// J91, for a list scrolled away from its top. A list of thirty rows and more, on a device of the test's own, with
// dev-menu's question answered, scrolled from its top by its scroller's own `scrollTo`. dev-menu's menu is opened, a
// blocking question: its row is drawn at the list's end, far below the window, the list stands where it was
// scrolled to. John's own Refresh then sorts the list and brings it to its top: the question
// stands among the questions. (Until J91 the arrival waited behind a pill while the list was scrolled, S5.7.)
test("anArrivalWhileTheListIsScrolledComesAtTheEndAndTheListStandsWhereItStood", async ({ fresh }) => {
  test.setTimeout(STILLNESS_TEST_MS);
  // With dev-menu's question answered, the stream holds no card of it.
  await answerMenuInThePane();
  const { page } = await pairIn(fresh, uniqueName("scrolled"));
  const end = await longStream(page, LONG_ROWS);
  try {
    await openStream(page);
    const rows = page.getByTestId("row"), menu = question(page, "dev-menu");
    await expect.poll(() => rows.count(), { message: "the rows of the long list", timeout: ROW_WAIT_MS }).toBeGreaterThanOrEqual(LONG_ROWS);
    await expect(menu).toHaveCount(0, { timeout: ROW_WAIT_MS });
    expect(await scrolledFromTop(page), "how far the list stands from its top as it is opened").toBe(0);
    const stood = await scrolledFromTop(page, SCROLLED_PX);
    expect(stood, "how far the list was scrolled from its top").toBe(SCROLLED_PX);

    // An arrival: its row is drawn at the list's end, under NEW, out of the window, and the list stands where it stood.
    openForm("dev-menu");
    await expect(menu).toHaveCount(1, { timeout: ROW_WAIT_MS });
    expect(await sectionOf(menu)).toBe("new");
    await expect(menu, "the arrival stands below the window").not.toBeInViewport();
    expect(await scrolledFromTop(page), "how far the list stands from its top once the arrival is drawn").toBe(stood);

    // The page loaded anew: the list is opened sorted and at its top, and the question stands among the questions.
    await openListAnew(page);
    await expect.poll(() => scrolledFromTop(page), "how far the list stands from its top once it is opened anew").toBe(0);
    await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
    expect(await sectionOf(menu)).toBe("questions");
  } finally {
    await end();
  }
});

// J100, for a question answered at the terminal while a pointer is down on its row (the coordinator's call: an
// entry that closes by another hand leaves at once too): the row is gone, pointer or no pointer, nothing greyed is
// kept in its place, and a swipe that was under way on it went with it. The lift that follows lands on no row of
// it, and does nothing.
test("aQuestionAnsweredAtTheTerminalUnderAPointerIsGoneAtOnce", async ({ page, profile }, info) => {
  test.setTimeout(240_000);
  const phone = info.project.name.endsWith("-phone");
  openForm("dev-menu");
  const seen = watch(profile.context);
  await openStream(page);
  const menu = question(page, "dev-menu");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await menu.getAttribute("data-item")) ?? "";
  const states = await recordRow(page, id);
  // A pointer down on the row: the mouse; and on a phone a finger that swipes the row a little way, short of any
  // release that acts, and stays down. That finger lifts on the list.
  let lift: () => Promise<void>;
  if (phone) {
    await swipe(menu, 40, 60);
    await expect(menu).toHaveAttribute("data-swiping", "true");
    lift = () => page.getByTestId("stream").dispatchEvent("pointerup", { pointerId: SWIPE_FINGER, pointerType: "touch", isPrimary: true });
  } else {
    lift = await holdPointer(page, menu.getByTestId("row-open"), false);
  }
  paneKeys("dev-menu", ["1", "Enter"]);
  // hera finds the pane answered by itself, within 90 s: by its read of the session, or by the loop's next pass. The item has no row from then on.
  await expect.poll(async () => (await states()).at(-1), { message: "the question answered at the terminal has no row", timeout: ROW_WAIT_MS + 30_000 }).toBe("gone");
  await expect(rowOf(page, id)).toHaveCount(0);
  await expect(page.locator('.row[aria-disabled="true"]'), "nothing greyed is kept in the list").toHaveCount(0);
  // The swipe on it went with it, and the lift does nothing: no row is swiped, no item is opened, nothing is written.
  await expect(page.locator('[data-testid="row"][data-swiping="true"]')).toHaveCount(0);
  await lift();
  await expect(rowOf(page, id)).toHaveCount(0);
  await expect(page.getByTestId("item"), "the lift opened no item").toHaveCount(0);
  const all = await states();
  expect(all[0], "the row as it stood").toBe("||Which policy should be used for this evaluation?");
  if (phone) expect(all, "the row under the finger's swipe").toContain("true||Which policy should be used for this evaluation?");
  expect(seen.bodies("POST", "/answer"), "nothing was answered from the page").toEqual([]);
});

test("theFilterNamesWhatItHides", async ({ page, guard, browserName }, info) => {
  // A notice of this test's own: since J92 the fleet's stall makes none, so a key is withheld from dev-limited, for a reason no other test gave.
  fleet(["set", "dev-limited", "hold=none"]);
  scan();
  const set = fleet(["set", "dev-limited", "hold=e2e filter " + info.project.name + " " + String(Date.now())]);
  expect(set.status, set.stderr).toBe(0);
  scan();
  try {
    await openStream(page);
    const rows = page.getByTestId("row"), title = page.getByTestId("stream-title");
    await expect(rows.and(page.locator('[data-kind="notice"]')).first()).toBeVisible({ timeout: ROW_WAIT_MS });
    const all = await rows.count(), titled = (await title.textContent()) ?? "";
    await page.getByTestId("filter-open").click();
    await page.locator('[data-testid="filter-kind"][data-kind="notice"]').check();
    await page.getByTestId("filter-done").click();
    await expect(page.getByTestId("filter-bar")).toHaveText(/^Filtered: NOTICE \u00B7 \d+ hidden \(\d+ blocking\)/);
    await expect(title).toHaveText(titled);
    await expect(rows.and(page.locator(':not([data-kind="notice"])'))).toHaveCount(0);
    expect(await rows.count()).toBeLessThan(all);
    await page.getByTestId("filter-clear").click();
    await expect(page.getByTestId("filter-bar")).toHaveCount(0);
    await expect(rows).toHaveCount(all);
    await takeSelectReports(guard, browserName, 1);
  } finally {
    fleet(["set", "dev-limited", "hold=none"]);
  }
});

test("aRowsButtonsAndMenuWithoutTouch", async ({ page }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a pointer that hovers");
  openForm("dev-menu");
  await openStream(page);
  const menu = question(page, "dev-menu"), buttons = menu.locator(".row-actions"), items = menu.getByTestId("row-menu").getByTestId("menu-item");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  // The question came while the list was shown, and stands at its end (J91), where its card is made twice (the
  // gateway's own): the row that is read is the one that stands once that is over, brought into view before its
  // age's place is taken, so that the hover scrolls nothing.
  await page.waitForTimeout(SECOND_WORD_MS);
  await menu.scrollIntoViewIfNeeded();
  // The row's own buttons are there for a pointer that hovers, and not before it does. They stand where the row's
  // age stands, at the end of its first line: while they are shown the age is not drawn, so that no icon of theirs
  // is drawn over it, and it is back, at its place, when they go.
  const age = menu.locator(".row-age");
  const overTheAge = (): Promise<boolean> => menu.evaluate((row) => {
    const under = row.querySelector(".row-age")?.getBoundingClientRect();
    if (under === undefined) throw new Error("the row has no age");
    return [...row.querySelectorAll(".row-actions button")].some((button) => {
      const box = button.getBoundingClientRect();
      return box.left < under.right && box.right > under.left && box.top < under.bottom && box.bottom > under.top;
    });
  });
  // The question came while the list was shown, and stands at its end (J91), which may be at the window's foot: it
  // is brought into view before anything of it is measured, so that the hover scrolls nothing.
  await menu.scrollIntoViewIfNeeded();
  await page.mouse.move(2, 2);
  await expect(buttons).toHaveCSS("opacity", "0");
  await expect(age).toHaveCSS("visibility", "visible");
  const ageAt = await age.boundingBox();
  await menu.hover();
  await expect(buttons).toHaveCSS("opacity", "1");
  await expect(buttons).toHaveCSS("pointer-events", "auto");
  expect(await overTheAge(), "a button at the row's end stands where the age stands").toBe(true);
  await expect(age, "the age is not drawn under the row's buttons").toHaveCSS("visibility", "hidden");
  expect(await age.boundingBox(), "the age keeps its room").toEqual(ageAt);
  expect(await menu.getByTestId("row-action").evaluateAll((all) => all.map((one) => one.getAttribute("data-action")))).toEqual(["answer:1", "answer:2", "read", "flag"]);
  // More opens the row's menu.
  await menu.getByTestId("row-more").click();
  await expect(menu.getByTestId("row-menu")).toBeVisible();
  for (const name of ["Open terminal view", "Not a question", "Copy id"]) await expect(items.filter({ hasText: name })).toHaveCount(1);
  const byMore = await items.allTextContents();
  await page.keyboard.press("Escape");
  await expect(menu.getByTestId("row-menu")).toHaveCount(0);
  // And so does a right click on the row.
  await menu.getByTestId("row-open").click({ button: "right", position: ROW_START });
  await expect(menu.getByTestId("row-menu")).toBeVisible();
  expect(await items.allTextContents()).toEqual(byMore);
  await page.keyboard.press("Escape");
  await expect(menu.getByTestId("row-menu")).toHaveCount(0);
});

// John's J62 (2026-11-24; the parity pass's Task 49): Copy id of a row's menu hands the clipboard the row's id, the
// menu shuts, and the page's notice says `Copied`, in the success tone, for the passing line's 2 s. No item's screen
// opens and nothing is written to hera. The clipboard is the test's own stand-in, and what the notice said is
// recorded from before the press. `Could not copy.` is held on the item's screen (item.spec.ts).
test("copyIdOnARowsMenuSaysCopiedOnTheNotice", async ({ page, profile }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a pointer that hovers");
  openForm("dev-menu");
  const seen = watch(profile.context);
  await openStream(page);
  const menu = question(page, "dev-menu");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await menu.getAttribute("data-item")) ?? "";
  expect(id, "the row's own id").not.toBe("");
  const taken = await standInClipboard(page, true), said = await noticeSaid(page);
  await menu.hover();
  await menu.getByTestId("row-more").click();
  await menu.getByTestId("row-menu").locator('[data-testid="menu-item"][data-action="copy"]').click();
  await expect(menu.getByTestId("row-menu"), "the menu is gone").toHaveCount(0);
  await expect.poll(taken, "what Copy id put on the clipboard").toEqual([id]);
  await expect.poll(said, { message: "what the notice said, from before the press", timeout: ACT_WAIT_MS }).toEqual([["", "neutral"], ["Copied", "success"], ["", "neutral"]]);
  await expect(page.getByTestId("item"), "no item's screen opened").toHaveCount(0);
  expect(itemWrites(seen), "nothing was written to any item").toEqual([]);
});

// John's J253 (2026-12-21: "I see three implicit buttons show up: open, a little dialogue icon, and then the dot, dot,
// dot. I don't need open, because clicking on the item already opens it. So what I want you to do is change open to
// read"). Under a pointer that hovers, the row of dev-prose's chat ends with its leave action, Done for now, drawn as Mark
// read is, the look's check under its own name (in its words until the review of CC-227, which widened the row's end over
// its title), then Chat, Flag (J272) and More: no Open, the row's own control opening it. A press on Done for now leaves the chat by the
// write of its menu's entry, one POST of `done`, under the hold and the strip's Undo, which brings the row back; and the
// menu's own Done for now makes the same write. The device is the test's own, with a hold.
test("aChatsRowEndsWithDoneForNowChatFlagAndMoreAndItsPressIsTheMenusWrite", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a pointer that hovers");
  test.setTimeout(STILLNESS_TEST_MS);
  const { page, seen } = await ownDevice(fresh, HOLD_S);
  const prose = chatRow(page, "dev-prose"), line = page.getByTestId("strip-line"), undo = page.getByTestId("strip-undo");
  await expect(prose).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await prose.getAttribute("data-item")) ?? "";
  expect(id, "the row is a chat's").toMatch(/^chat:/);
  const done = "/v1/chats/" + id + "/done";
  // What stands at the row's end, each by its test id, what it does, its words, its name and its icon.
  const atItsEnd = (): Promise<(string | null)[][]> => prose.locator(".row-actions > button").evaluateAll((all) => all.map((one) =>
    [one.getAttribute("data-testid"), one.getAttribute("data-action"), (one.textContent ?? "").trim(), one.getAttribute("aria-label"),
      one.querySelector("[data-icon]")?.getAttribute("data-icon") ?? null]));
  // The chat was left by the test's `count`th Done for now: one POST of `done` more, held, the strip's line with its Undo, and the row gone; and
  // the Undo brings the row back, hera having cancelled the hold.
  const leftAndBack = async (count: number): Promise<void> => {
    await expect(line).toHaveText("Done for now \u00B7 dev-prose");
    await expect(undo).toBeVisible();
    await expect.poll(() => seen.responses("POST", "/done").length, { timeout: WRITE_WAIT_MS }).toBe(count);
    expect(seen.responses("POST", "/done").map((answer) => answer.status), "hera held each").toEqual(Array.from({ length: count }, () => 202));
    expect(seen.paths("POST").filter((path) => path.endsWith("/done")), "one POST of done for each press").toEqual(Array.from({ length: count }, () => done));
    const hold = String(member(seen.responses("POST", "/done")[count - 1]?.json, "hold_id"));
    await expect(rowOf(page, id), "the chat's row has left the list").toHaveCount(0, { timeout: WRITE_WAIT_MS });
    await undo.click();
    await cancelled(seen, hold);
    await expect(rowOf(page, id), "the row, back at the Undo").toBeVisible({ timeout: WRITE_WAIT_MS });
  };

  await waitedOut(page, LIST_SETTLE_MS);
  await prose.scrollIntoViewIfNeeded();
  await prose.hover();
  await expect(prose.locator(".row-actions")).toHaveCSS("opacity", "1");
  expect(await atItsEnd(), "the row's end under the pointer").toEqual([["row-action", "done", "", "Done for now", "check"], ["row-action", "chat", "", "Chat", "chat"],
    ["row-action", "flag", "", "Flag", "flag"], ["row-more", null, "", "More", "more"]]);
  await rowButton(prose, "done").click();
  await leftAndBack(1);

  // The menu's Done for now, on the row come back: the same write.
  await waitedOut(page, LIST_SETTLE_MS);
  await prose.hover();
  await prose.getByTestId("row-more").click();
  await prose.getByTestId("row-menu").locator('[data-testid="menu-item"][data-action="done"]').click();
  await leftAndBack(2);
  const [byButton, byMenu] = seen.bodies("POST", "/done").map((body) => ({ ...objectOf(body), write_id: null }));
  expect(byButton, "the button's write is the menu's, but for its own write_id").toEqual(byMenu);
  expect(itemWrites(seen), "nothing was written to any item").toEqual([]);
});

// How long a full swipe's label has to show, and how many swipes swipeAtRest makes at the most.
const LABEL_MS = 1_500;
const SWIPES_MOST = 3;

// A full swipe on `row` from its leading edge, by `full` CSS pixels, begun while the row waits for nothing, and
// held: the function given back lifts the finger. The list is the fleet's as well as the test's (J82: a row leaves
// the stream by itself once it is no longer current, a section's newest row comes at its head, and a row that
// grows or shrinks moves the rows under it), and whenever a row leaves, comes above or is drawn taller or shorter,
// the rows that stay wait for the list's settle time, in which a swipe that begins shows no label and commits
// nothing. So the swipe is begun once `answer`, a button of the row's own that starts a write, is drawn waiting
// no more; and where it still shows no label, since a wait began between that reading and the finger, it is
// lifted, which commits nothing, and made again once the settle time has passed, SWIPES_MOST times at the most.
// The last swipe is given back as it stands: a test's own assertion says what it shows.
async function swipeAtRest(page: Page, row: Locator, answer: Locator, full: number): Promise<() => Promise<void>> {
  for (let turn = 1; ; turn += 1) {
    await expect(answer, "the row's own answer waits no more").toBeEnabled();
    const lift = await swipe(row, 40, full);
    const named = await row.getByTestId("swipe-label").waitFor({ state: "visible", timeout: LABEL_MS }).then(() => true, () => false);
    if (named || turn >= SWIPES_MOST) return lift;
    await lift();
    await waitedOut(page, LIST_SETTLE_MS);
  }
}

test("aSwipeAnswersARoutineRowAndOnlyThat", async ({ page, profile }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: a finger");
  // A full swipe commits the recommended option, and a session's own call marks none: dev-menu declares a question that does.
  await answerMenuInThePane();
  declare("dev-menu", ["--ask", "Keep the fixture policy as it is?", ...KEEP_OR_NOT, "--recommended", "A", "--blocking"]);
  openForm("dev-permission");
  const seen = watch(profile.context);
  await openStream(page, HOLD_S);
  const menu = question(page, "dev-menu"), permission = question(page, "dev-permission"), line = page.getByTestId("strip-line");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(permission).toBeVisible({ timeout: ROW_WAIT_MS });
  // hera says a question just asked a second time, seconds later, and reads it again: a row whose words change
  // while a finger swipes it takes nothing at the lift (seen once in webkit-phone, the row reading `re-read` at
  // the failure). The rows are left until hera has said all of it.
  await page.waitForTimeout(SECOND_WORD_MS);
  const width = (await menu.boundingBox())?.width ?? 0;
  const full = Math.ceil(width * 0.6) + 8;
  // A row that has just come to its place takes no write for the list's settle time (LIST_SETTLE_MS), and a swipe
  // that begins inside it shows no label and takes nothing, whenever it is lifted: the second row came a moment
  // ago, and may have moved the first.
  await waitedOut(page, LIST_SETTLE_MS);

  // A full swipe on a routine row names what it commits before the finger lifts, and answers when it does. The
  // swipe is begun while the row waits for nothing (swipeAtRest): the fleet may take a row out of the list, or
  // bring or write one anew, at any moment, and every row then waits again.
  let lift = await swipeAtRest(page, menu, rowButton(menu, "answer:A"), full);
  await expect(menu).toHaveAttribute("data-swiping", "true");
  await expect(menu.getByTestId("swipe-label")).toHaveText("A \u00B7 Keep \u2605");
  expect(seen.bodies("POST", "/answer")).toEqual([]);
  await lift();
  await expect(line).toHaveText("Answered Keep \u00B7 dev-menu");
  await expect.poll(() => seen.bodies("POST", "/answer").map((body) => member(body, "path"))).toEqual(["swipe"]);
  // Undo, by a finger's tap: the strip ends a finger's tap on its own ground, and leaves its Undo's alone (look/tapEnds.ts, tapTaken).
  await page.getByTestId("strip-undo").tap();
  await expect(menu).toBeVisible({ timeout: WRITE_WAIT_MS });

  // The same swipe on a risky row names nothing and sends nothing: it leaves the one button, Open.
  lift = await swipe(permission, 40, full);
  await expect(permission).toHaveAttribute("data-swiping", "true");
  await expect(permission.getByTestId("swipe-label")).toHaveCount(0);
  await lift();
  await expect(permission.getByTestId("swipe-action")).toHaveText(["Open"]);
  expect(seen.bodies("POST", "/answer")).toHaveLength(1);

  // A swipe to the right that starts 10 CSS pixels from the screen's left edge is the browser's, and moves no row.
  lift = await swipe(menu, 10, full);
  await expect(page.locator('[data-testid="row"][data-swiping]')).toHaveCount(0);
  await expect(page.getByTestId("swipe-label")).toHaveCount(0);
  await lift();
  await expect(menu).toBeVisible();
  expect(seen.bodies("POST", "/answer")).toHaveLength(1);
  // The session goes on without an answer, so that its question stands beside no menu of the cases after this one.
  later("dev-menu", "Never mind.", { unposted: true });
  scan();
});

// J82: a question is answered by a tap from the list. Its row shows its options as buttons under their own words,
// with no hover and no swipe, in every project: a finger's tap in the phone ones, a mouse's click in the desktop
// ones. The press is the screen's answer under its hold, which the strip's Undo takes back, and the row comes back
// with its buttons. A risky row has its buttons too, in the danger's outline, under its `!` (J127, John's word of
// 2026-12-03, of a push approval's row that listed its options in plain words: a row never shows what he cannot act
// on; until then a risky row had none). No button stands
// outside its row, and the page scrolls nowhere sideways. On a keyboard, Tab goes from the row's own control to its
// options in their order.
test("aTapOnAnOptionButtonAnswersUnderTheHoldAndARiskyRowsButtonsAreTheDangers", async ({ page, profile }, info) => {
  const phone = info.project.name.endsWith("-phone");
  openForm("dev-menu");
  openForm("dev-permission");
  const seen = watch(profile.context);
  const menu = question(page, "dev-menu"), permission = question(page, "dev-permission"), line = page.getByTestId("strip-line");
  await openStream(page, HOLD_S);
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(permission).toBeVisible({ timeout: ROW_WAIT_MS });
  // The list is opened anew once hera lists both: a question that she comes to list while the list is shown stands
  // at its end, under NEW, and not among the questions (J91; stable.ts). The fleet's pass has paged the two by now
  // (`openForm`), and hera takes a pass at her next tick: where a session had answered its question before this case,
  // as dev-menu has behind any file that answers it, its row came some seconds after the list was drawn (seen
  // 2026-12-18 in chromium-desktop behind e2e/form.spec.ts, e2e/form-whole.spec.ts and e2e/item.spec.ts: `new` where
  // `questions` was read; a file run alone finds both listed already, the fleet's own start having asked them).
  await openListAnew(page);
  await expect(menu).toBeVisible();
  await expect(permission).toBeVisible();
  const revisions = async (): Promise<unknown[]> => {
    const ids = await Promise.all([menu.getAttribute("data-item"), permission.getAttribute("data-item")]);
    return page.evaluate(async (keys) => {
      const opened = indexedDB.open("inbox");
      const db = await new Promise<IDBDatabase>((resolve, reject) => { opened.onsuccess = () => resolve(opened.result); opened.onerror = () => reject(opened.error); });
      try {
        const store = db.transaction("cache").objectStore("cache");
        return await Promise.all(keys.map((id) => new Promise<unknown>((resolve, reject) => {
          const request = store.get("item:" + id);
          request.onsuccess = () => { const item: unknown = request.result; resolve(item !== null && typeof item === "object" && Reflect.get(item, "superseded") !== true ? [id, Reflect.get(item, "rev"), Reflect.get(item, "display_digest")] : null); };
          request.onerror = () => reject(request.error);
        })));
      } finally { db.close(); }
    }, ids);
  };
  let established: unknown[] = [];
  await expect.poll(async () => { established = await revisions(); return established.every((one) => Array.isArray(one) && typeof one[0] === "string" && typeof one[1] === "number" && typeof one[2] === "string"); }, { timeout: ROW_WAIT_MS }).toBe(true);
  const expected = established.map((one) => one as [string, number, string]);
  expect(await Promise.all([menu.getAttribute("data-rev"), permission.getAttribute("data-rev")]), "the rows show the cached revisions").toEqual(expected.map(([, rev]) => String(rev)));
  await page.addInitScript(() => {
    const read = (): void => {
      const rows = [...document.querySelectorAll('.stream-list [data-testid="row"][data-item]')];
      if (rows.length === 0) { requestAnimationFrame(read); return; }
      Reflect.set(window, "__firstSortedRows", rows.map((row) => {
        let section = row.closest(".stream-list > li");
        while (section !== null && !section.classList.contains("run-head")) section = section.previousElementSibling;
        return [row.getAttribute("data-item"), row.getAttribute("data-rev"), section?.getAttribute("data-section") ?? null];
      }));
    };
    requestAnimationFrame(read);
  });
  await paced(page);
  await page.reload();
  await live(page);
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(permission).toBeVisible({ timeout: ROW_WAIT_MS });
  const first: unknown = await page.evaluate(() => Reflect.get(window, "__firstSortedRows"));
  expect(Array.isArray(first), "the first sorted drawing was recorded").toBe(true);
  for (const [id, rev] of expected)
    expect(first, "the current fixture revision was in the first sorted drawing").toContainEqual([id, String(rev), "questions"]);
  expect(await revisions(), "the sorted list opened on the same fixture revisions").toEqual(established);
  for (const row of [menu, permission])
    expect(await sectionOf(row), "a question stands among the questions").toBe("questions");
  const options = menu.getByTestId("row-options").getByRole("button");
  await expect(options.first()).toBeVisible();
  await expect(options.first()).toHaveText(STRICT);
  await expect(options.first()).toHaveAttribute("aria-label", "Answer 1: " + STRICT);
  await expect(options.first()).toHaveAttribute("data-action", "answer:1");
  expect(await options.count(), "dev-menu's options, each a button").toBeGreaterThanOrEqual(2);
  expect(await options.evaluateAll((all) => all.map((one) => one.tagName + ":" + (one.getAttribute("type") ?? "") + ":" + String((one as HTMLButtonElement).tabIndex))))
    .toEqual((await options.allTextContents()).map(() => "BUTTON:button:0"));
  // The risky row: its `!`, and its options as buttons of the danger's outline, none of them the look's primary one, each an answer of its key.
  const risky = permission.getByTestId("row-options").getByRole("button");
  await expect(permission.getByTestId("row-bang")).toHaveCount(1);
  expect(await risky.count(), "dev-permission's options, each a button").toBeGreaterThanOrEqual(2);
  expect(await risky.evaluateAll((all) => all.map((one) => [one.className, /^answer:./.test(one.getAttribute("data-action") ?? "")])), "each of the danger's outline, and an answer")
    .toEqual((await risky.allTextContents()).map(() => ["btn btn--danger", true]));
  expect(await options.evaluateAll((all) => all.filter((one) => one.classList.contains("btn--danger")).length), "dev-menu's own options in the danger's outline").toBe(0);
  // Each option stands inside its row, and the page is no wider than its window.
  const fits = await menu.evaluate((row) => {
    const box = row.getBoundingClientRect();
    const inside = [...row.querySelectorAll('[data-testid="row-options"] button')].every((button) => {
      const own = button.getBoundingClientRect();
      return own.width > 0 && own.left >= box.left && own.right <= box.right + 0.5;
    });
    return [inside, document.documentElement.scrollWidth <= document.documentElement.clientWidth];
  });
  expect(fits, "the options inside their row, and no scroll sideways").toEqual([true, true]);
  // At every width the first option begins under the question it answers, where the row's line begins, and two
  // options on one line stand apart by half the root's size of type, 8 CSS pixels as a browser has it: each a
  // target of its own.
  const laid = await menu.evaluate((row) => {
    const words = row.querySelector('[data-testid="row-line"]')?.getBoundingClientRect();
    const boxes = [...row.querySelectorAll('[data-testid="row-options"] button')].map((button) => button.getBoundingClientRect());
    const [first, second] = boxes;
    if (words === undefined || first === undefined || second === undefined) throw new Error("the row's line or its options are not drawn");
    return { begins: first.left - words.left, sameLine: Math.abs(first.top - second.top) < 1, apart: second.left - first.right, unit: Number.parseFloat(getComputedStyle(document.documentElement).fontSize) / 2 };
  });
  expect(Math.abs(laid.begins), "the first option begins where the row's line begins: " + JSON.stringify(laid)).toBeLessThanOrEqual(2);
  expect([laid.sameLine, laid.apart >= laid.unit - 0.5], "dev-menu's two options stand on one line, half a rem apart: " + JSON.stringify(laid)).toEqual([true, true]);
  // A row that has just come to its place takes no write for the list's settle time.
  await waitedOut(page, LIST_SETTLE_MS);
  if (!phone) {
    await menu.getByTestId("row-open").focus();
    await page.keyboard.press("Tab");
    await expect(options.first()).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(options.nth(1)).toBeFocused();
    await menu.hover();
  }
  expect(seen.bodies("POST", "/answer")).toEqual([]);
  if (phone) await options.first().tap();
  else await options.first().click();
  await expect(line).toHaveText("Answered " + STRICT + " \u00B7 dev-menu");
  await expect(menu).toHaveCount(0);
  await expect.poll(() => seen.bodies("POST", "/answer").map((body) => [member(body, "choice"), member(body, "path")])).toEqual([["1", "screen"]]);
  // Undo inside the hold: the row is back, its options with it, and nothing more was sent.
  if (phone) await page.getByTestId("strip-undo").tap();
  else await page.getByTestId("strip-undo").click();
  await expect(menu).toBeVisible({ timeout: WRITE_WAIT_MS });
  await expect(options.first()).toHaveText(STRICT);
  expect(seen.bodies("POST", "/answer")).toHaveLength(1);
});

// J82 had a section's header read the gateway's own number, and its words alone where the gateway sent none. Since
// J126 (John's word of 2026-12-03, with a badge of 1 over an empty list: "If the inbox is empty, there should be no
// content on the right and no badge") every number of the Inbox is counted from the rows it lists: a header reads
// the number of the rows under it, and the title the number of them all, whatever the gateway's counts say and
// whether it sends a section's number or none. Each answer of a sync is given three numbers no list of the fleet's
// has, or has them taken out, by the test; the stream's first frame is hera's own counts and would take a sync's
// place, so it is held.
test("theSectionsHeadersCountTheirOwnRowsWhateverTheGatewaySends", async ({ page }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "once in each engine, in the desktop projects");
  openForm("dev-menu");
  await openStream(page);
  const menu = question(page, "dev-menu");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  const ofSync = (url: URL): boolean => url.pathname === "/v1/sync";
  // The page loaded again, every sync of it answered with hera's own page whose counts `change` made.
  const loadedWith = async (change: (counts: Record<string, unknown>) => Record<string, unknown>): Promise<void> => {
    await page.unroute(ofSync);
    await page.route(ofSync, async (route) => {
      const response = await route.fetch();
      const body: unknown = response.status() === 200 ? await response.json() : null;
      if (typeof body !== "object" || body === null) {
        await route.fulfill({ response });
        return;
      }
      const had: unknown = Reflect.get(body, "counts");
      await route.fulfill({ response, json: { ...body, counts: change({ ...(typeof had === "object" ? had : null) }) } });
    });
    await paced(page);
    await page.reload();
    await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  };
  await page.route((url) => url.pathname === "/v1/stream", () => undefined);
  // Each section drawn, by its head's words and the number of the rows that stand under it; and the title, with the number of them all.
  const counted = (): Promise<{ heads: [string, string][]; title: string | null; rows: number }> => page.evaluate(() => {
    const heads = [...document.querySelectorAll(".stream-list > .run-head")].filter((head) => ["questions", "chats", "notices"].includes(head.getAttribute("data-section") ?? ""));
    const under = (head: Element): number => {
      let rows = 0;
      for (let at = head.nextElementSibling; at !== null && !at.classList.contains("run-head"); at = at.nextElementSibling) if (at.matches('[data-testid="row"]')) rows += 1;
      return rows;
    };
    return {
      heads: heads.map((head): [string, string] => [(head.textContent ?? "").trim(), (head.getAttribute("data-section") ?? "").toUpperCase() + " " + String(under(head))]),
      title: document.querySelector('[data-testid="stream-title"]')?.textContent ?? null, rows: document.querySelectorAll('[data-testid="row"][data-item]').length,
    };
  });
  const countsItsRows = async (what: string): Promise<void> => {
    const now = await counted();
    expect(now.heads.length, what + ": the sections drawn").toBeGreaterThan(0);
    for (const [reads, rows] of now.heads) expect(reads, what + ": a header reads the number of its own rows").toBe(rows);
    expect(now.title, what + ": the title reads the number of the rows").toBe("Inbox " + String(now.rows));
  };
  // A gateway that says 41, 17 and 23, which no list here holds; and one that sends none.
  await loadedWith((counts) => ({ ...counts, unread: 81, questions: 41, chats: 17, notices: 23 }));
  await countsItsRows("under a gateway's own numbers");
  await expect(page.getByTestId("section-questions")).not.toHaveText("QUESTIONS 41");
  await loadedWith((counts) => Object.fromEntries(Object.entries(counts).filter(([key]) => !["questions", "chats", "notices"].includes(key))));
  await countsItsRows("under a gateway that sends no section's number");
  await expect(menu.getByTestId("row-options").getByRole("button").first()).toBeVisible();
});

test("theKeysOfTheStream", async ({ page, profile, guard, browserName }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a keyboard");
  openForm("dev-menu");
  openForm("dev-permission");
  const seen = watch(profile.context);
  await openStream(page, HOLD_S);
  const rows = page.getByTestId("row"), selected = page.locator('[data-testid="row"][data-selected="true"]'), item = page.getByTestId("item");
  const menu = question(page, "dev-menu"), permission = question(page, "dev-permission");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(permission).toBeVisible({ timeout: ROW_WAIT_MS });
  let ids = await rows.evaluateAll((all) => all.map((one) => one.getAttribute("data-item") ?? ""));
  // J or K until the row `row` is the selected one, by the order the list stands in.
  const select = async (row: Locator): Promise<void> => {
    const wanted = (await row.getAttribute("data-item")) ?? "";
    for (let presses = 0; presses < ids.length; presses += 1) {
      const now = (await selected.count()) === 0 ? null : await selected.getAttribute("data-item");
      if (now === wanted) return;
      await page.keyboard.press(now !== null && ids.indexOf(now) > ids.indexOf(wanted) ? "k" : "j");
    }
    await expect(row).toHaveAttribute("data-selected", "true");
  };

  // J selects the first row, and the next; K goes back.
  await page.keyboard.press("j");
  await expect(selected).toHaveAttribute("data-item", ids[0] ?? "");
  await page.keyboard.press("j");
  await expect(selected).toHaveAttribute("data-item", ids[1] ?? "");
  await page.keyboard.press("k");
  await expect(selected).toHaveAttribute("data-item", ids[0] ?? "");
  // Return opens the selected row.
  await page.keyboard.press("Enter");
  await expect(item).toHaveAttribute("data-item", ids[0] ?? "");
  await page.waitForTimeout(HAND_MS);
  await page.keyboard.press("Escape");
  await expect(item).toHaveCount(0);

  // On a selected routine row a digit answers, by the keyboard's path.
  await select(menu);
  await page.keyboard.press("2");
  await expect(page.getByTestId("strip-line")).toHaveText("Answered Permissive \u00B7 dev-menu");
  await expect.poll(() => seen.bodies("POST", "/answer").map((body) => [member(body, "choice"), member(body, "path")])).toEqual([["2", "keyboard"]]);
  await page.getByTestId("strip-undo").click();
  await expect(menu).toBeVisible({ timeout: WRITE_WAIT_MS });
  // The row is back at the list's end, after every row that stood (the hard rule, J117, John's word of 2026-12-03; where it stood, until then),
  // and stands there: the walks below go by the order the list has now.
  ids = await rows.evaluateAll((all) => all.map((one) => one.getAttribute("data-item") ?? ""));
  expect(ids.at(-1), "the row he answered, back at the list's end").toBe(await menu.getAttribute("data-item"));

  // On a selected risky row a digit and Y open the item, and send nothing.
  const risky = (await permission.getAttribute("data-item")) ?? "";
  for (const key of ["1", "y"]) {
    await select(permission);
    await page.keyboard.press(key);
    await expect(item).toHaveAttribute("data-item", risky);
    await expect(item.locator("[data-armed]")).toHaveCount(0);
    await page.waitForTimeout(HAND_MS);
    await page.keyboard.press("Escape");
    await expect(item).toHaveCount(0);
  }
  expect(seen.bodies("POST", "/answer")).toHaveLength(1);

  // With a field of the filter focused, J moves nothing.
  await select(menu);
  await page.getByTestId("filter-open").click();
  await page.getByTestId("filter-kind").first().focus();
  await page.keyboard.press("j");
  await expect(selected).toHaveAttribute("data-item", (await menu.getAttribute("data-item")) ?? "");
  await page.getByTestId("filter-done").click();
  await expect(page.getByTestId("filter-sheet")).toHaveCount(0);
  await takeSelectReports(guard, browserName, 1);
});

test("aHeldDigitAnswersOnce", async ({ page, profile }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a keyboard");
  openForm("dev-menu");
  const seen = watch(profile.context);
  await openStream(page, HOLD_S);
  const id = await openItem(page, "dev-menu");
  await page.waitForTimeout(HAND_MS);
  // The key held down: the keyboard repeats it, and one press is one act.
  await page.keyboard.down("2");
  await page.keyboard.down("2");
  await page.keyboard.down("2");
  await page.keyboard.up("2");
  await expect(page.getByTestId("strip-line")).toHaveText("Answered Permissive \u00B7 dev-menu");
  await expect.poll(() => seen.responses("POST", "/answer").length, { timeout: WRITE_WAIT_MS }).toBe(1);
  expect(seen.bodies("POST", "/answer").map((body) => [member(body, "choice"), member(body, "path")])).toEqual([["2", "keyboard"]]);
  await page.getByTestId("strip-undo").click();
  // The item never left the screen (the ruling on the pass of 2026-12-01): the Undo has landed once its question takes an answer again.
  await expect(page.getByTestId("item")).toHaveAttribute("data-item", id, { timeout: WRITE_WAIT_MS });
  await expect(page.getByTestId("strip-undo")).toHaveCount(0, { timeout: WRITE_WAIT_MS });
  await expect(option(page, "2")).toBeEnabled({ timeout: WRITE_WAIT_MS });
  const hold = String(member(seen.responses("POST", "/answer")[0]?.json, "hold_id"));
  await expect.poll(() => seen.responses("DELETE", "/v1/holds/" + hold).map((answer) => answer.status), { message: "hera cancelled the hold", timeout: WRITE_WAIT_MS }).toEqual([200]);
  expect(seen.bodies("POST", "/answer")).toHaveLength(1);
});

test("aReturnHeldOnMoreOpensItsMenuAndPressesNothing", async ({ page, profile }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a keyboard");
  openForm("dev-menu");
  const seen = watch(profile.context);
  await openStream(page);
  const menu = question(page, "dev-menu"), item = page.getByTestId("item");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });

  // A row's More: the first press opens the row's menu, whose focus goes to an item that starts no write, Open
  // pane, and the repeats, which come once it has the focus, press nothing there. A repeat that pressed that item
  // would shut the menu, and open the pane.
  const marked = menu.locator('[data-testid="menu-item"][data-focus="true"]');
  await menu.getByTestId("row-more").focus();
  await held(page, "Enter", marked);
  await expect(menu.getByTestId("row-menu")).toBeVisible();
  await expect(marked).toBeFocused();
  await expect(marked).toHaveAttribute("data-action", "pane");
  await page.waitForTimeout(NOTHING_SENT_MS);
  await expect(menu.getByTestId("row-menu")).toBeVisible();
  await expect(item.or(page.getByTestId("pane")).or(page.getByTestId("chat"))).toHaveCount(0);
  expect(itemWrites(seen), "nothing was written from the row's menu").toEqual([]);
  await page.keyboard.press("Escape");
  await expect(menu.getByTestId("row-menu")).toHaveCount(0);

  // The item's More: the same, with the focus on Copy id, where the repeats come. A repeat that pressed it would shut the menu.
  const id = await open(page, menu);
  await page.waitForTimeout(HAND_MS);
  await page.getByTestId("item-menu").focus();
  await held(page, "Enter", page.getByTestId("menu-copy"));
  await expect(page.getByTestId("item-menu")).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByTestId("menu-copy")).toBeFocused();
  await page.waitForTimeout(NOTHING_SENT_MS);
  await expect(page.getByTestId("item-menu")).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByTestId("menu-read")).toBeVisible();
  await expect(item).toHaveAttribute("data-item", id);
  expect(itemWrites(seen), "nothing was written from the item's menu").toEqual([]);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("menu-copy")).toHaveCount(0);
});

test("aSecondPressAnswersNoRowThatMovedUp", async ({ fresh, guard, browserName }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a pointer that hovers");
  test.setTimeout(STILLNESS_TEST_MS);
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  await answerDialogInThePane();
  openForm("dev-menu");
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("still"));
  const typed = typedIn("dev-prose");
  // A routine poll of the test's own beside dev-menu's question: the two polls of the fleet's own group.
  const asked = "ask:" + declare("dev-prose", ["--ask", "Keep the fixture rows where they are?", ...KEEP_OR_NOT, "--blocking"]);
  scan();
  await openStream(page, HOLD_S);
  const menu = question(page, "dev-menu");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(rowOf(page, asked)).toBeVisible({ timeout: ROW_WAIT_MS });
  // hera says a question just asked a second time, seconds later, and a row whose words change waits where it
  // stands for its settle time, which under a stopped clock never ends: the rows are left until hera has said both.
  await page.waitForTimeout(SECOND_WORD_MS);
  const menuId = (await menu.getAttribute("data-item")) ?? "";
  // The list is filtered to those two, so that the one stands right above the other, whichever came first, and
  // the steward's question is no row of it: its polls, of the group the fleet's own sessions are in.
  await page.getByTestId("filter-open").click();
  await page.locator('[data-testid="filter-kind"][data-kind="poll"]').check();
  await page.getByTestId("filter-group").selectOption({ label: "dev-fleet" });
  await page.getByTestId("filter-done").click();
  await expect(page.getByTestId("row")).toHaveCount(2, { timeout: ROW_WAIT_MS });
  const [upperId = "", lowerId = ""] = await page.getByTestId("row").evaluateAll((all) => all.map((one) => one.getAttribute("data-item") ?? ""));
  expect([upperId, lowerId].sort(), "the two polls under the filter").toEqual([asked, menuId].sort());
  const upper = rowOf(page, upperId), lower = rowOf(page, lowerId);
  // Since J82 the buttons at a row's far end are no answers: dev-menu's Mark read and More, the declared poll's
  // Mark read, Chat and More. So dev-menu's Mark read stands where the poll's Chat does, a control that starts a
  // write, and the poll's Mark read where dev-menu's row has no control. Each row's options stand under its lines,
  // from one place across the row: the first option of each, by its key, is the answer pressed below, at a point
  // inside both as they stand one after the other.
  const key = (id: string): string => (id === menuId ? "1" : "A");
  const underMarkRead = upperId === menuId ? { action: "chat", ...WAITING } : null;

  // The page's clock stands from here on, every row having stood at its place for the list's settle time
  // (LIST_SETTLE_MS): what follows is inside a row's wait for as long as the test says.
  await stopClock(page);
  await letPass(page, LIST_SETTLE_MS);

  // Mark read by a double click: one request, the first row's. The row under it moved up as the first left, a
  // control of its own that starts a write where the pressed one stood, drawn waiting, and the second click did nothing.
  await upper.hover();
  let point = await middleOf(rowButton(upper, "read"));
  await rowButton(upper, "read").dblclick();
  await expect(upper).toHaveCount(0);
  // The row comes up over the slide's time, by the engine's clock, which the page's stopped one does not hold, and takes no pointer on its way (J114, src/ui/look/slide.ts).
  await expect.poll(() => buttonAt(lower, point), "the control of the row that moved up, where the pressed one stood").toEqual(underMarkRead);
  await expect.poll(() => itemWrites(seen)).toEqual([write(upperId, "read")]);
  // A click of its own after a real move of the pointer over that row, still inside its wait: nothing. Where no
  // control of that row stands there, a press would open the row, which is no write and is not this case's.
  if (underMarkRead !== null) {
    await page.mouse.move(point.x + 3, point.y + 2);
    await pressAtRest(page);
    await page.waitForTimeout(NOTHING_SENT_MS);
    expect(await buttonAt(lower, point), "the row still waits: the page's clock stands").toEqual(underMarkRead);
  }
  expect(itemWrites(seen), "nothing was written to the row that moved up").toEqual([write(upperId, "read")]);
  // The Mark read is undone inside its hold, and the first row is back: at the list's end, under the second, which does not move for it (the hard
  // rule, J117, John's word of 2026-12-03: "Don't EVER insert new items above existing items"; above the second, where it stood, until then).
  await expect.poll(() => seen.responses("POST", write(upperId, "read")).length, { timeout: WRITE_WAIT_MS }).toBe(1);
  const hold = member(seen.responses("POST", write(upperId, "read"))[0]?.json, "hold_id");
  const order = (): Promise<string[]> => page.getByTestId("row").evaluateAll((all) => all.map((one) => one.getAttribute("data-item") ?? ""));
  await page.getByTestId("strip-undo").click();
  await expect(upper).toBeVisible({ timeout: WRITE_WAIT_MS });
  await expect.poll(() => seen.responses("DELETE", "/v1/holds/" + String(hold)), { timeout: WRITE_WAIT_MS })
    .toEqual([{ status: 200, json: expect.objectContaining({ state: "cancelled", target: upperId }) }]);
  expect(await order(), "the row he marked read, back under the row that stood").toEqual([lowerId, upperId]);
  // The two stand so from here on, the row that was under now over the other: the answer below is to the one that stands first now.
  const top = lower, bottom = upper, topId = lowerId, bottomId = upperId;
  await letPass(page, FRAMES_MS);

  // An answer by a double click: one request, the first row's, and the second row is not answered.
  await letPass(page, LIST_SETTLE_MS);
  await top.hover();
  const pressed = await rowButton(top, "answer:" + key(topId)).boundingBox(), below = await rowButton(bottom, "answer:" + key(bottomId)).boundingBox();
  const leaves = await top.boundingBox(), stands = await bottom.boundingBox();
  if (pressed === null || below === null || leaves === null || stands === null) throw new Error("a row's first option is not drawn");
  // Where the second row's first option will stand once the first row has left: where the first row stood, higher by that row's height and by the
  // head of NEW, under which the row his Undo brought back stands (J117), the first row's own section leaving with its one row. The
  // two rows' lines may wrap to another number of lines, as an engine's own widths have it, so the two options need
  // not stand at one height in their rows: the press is made at a point inside both, where they share one. With a fine pointer a quick
  // answer is 28 CSS pixels tall (--control-min) and a row's line of marks about 23 with its gap, so two rows that differ by that one
  // line share 5 of them down: the press is at the middle of what they share, and they must share more than 4.
  const up = stands.y - leaves.y;
  const from = Math.max(pressed.y, below.y - up), to = Math.min(pressed.y + pressed.height, below.y - up + below.height);
  const left = Math.max(pressed.x, below.x), right = Math.min(pressed.x + pressed.width, below.x + below.width);
  expect([to - from > 4, right - left > 8], "the two rows' first options stand at one place, one after the other: " + JSON.stringify({ pressed, below, leaves })).toEqual([true, true]);
  point = { x: (left + right) / 2, y: (from + to) / 2 };
  await page.mouse.dblclick(point.x, point.y);
  await expect(top).toHaveCount(0);
  await expect.poll(() => buttonAt(bottom, point), "the answer of the row that moved up, where the pressed one stood, the slide over").toEqual({ action: "answer:" + key(bottomId), ...WAITING });
  const one = [write(upperId, "read"), write(topId, "answer")];
  await expect.poll(() => itemWrites(seen)).toEqual(one);
  // A press of its own where the pointer rests, inside the wait: nothing.
  await pressAtRest(page);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(itemWrites(seen), "a press inside the wait answered nothing").toEqual(one);
  // The wait over, the row's answer is drawn live. And the row that came up under John's pointer when he answered the one above it answers the pointer
  // where it rests, from its settle time's end (src/core/stream/stillness.ts; his word of 2026-12-02, and the ruling with it): STILL_HAND_MS after it
  // came, with no move of the pointer, his press answers it. Before that word such a row took no click however long he waited, and the page said nothing.
  await letPass(page, LIST_SETTLE_MS);
  expect(await buttonAt(bottom, point), "the row waits no more").toEqual({ action: "answer:" + key(bottomId), ...LIVE });
  await letPass(page, STILL_HAND_MS - LIST_SETTLE_MS);
  await expect(bottom).toBeVisible();
  await pressAtRest(page);
  await expect.poll(() => itemWrites(seen)).toEqual([...one, write(bottomId, "answer")]);
  expect(seen.bodies("POST", write(topId, "answer"))).toEqual([expect.objectContaining({ choice: key(topId), path: "screen" })]);
  expect(seen.bodies("POST", write(bottomId, "answer"))).toEqual([expect.objectContaining({ choice: key(bottomId), path: "screen" })]);
  await expect.poll(() => seen.responses("POST", "/answer").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202, 202]);

  // Each session takes its one answer in its pane.
  await page.clock.resume();
  await paneHolds("dev-menu", STRICT_TAKEN);
  await typedOnce("dev-prose", typed, KEPT);
  expect(itemWrites(seen)).toHaveLength(3);
  await takeSelectReports(guard, browserName, 1);
});

test("aQuestionChangedUnderAPointerLeavesItsRowAsItWasAndItsNewRowIsAnsweredAsItReads", async ({ fresh, guard }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a pointer that hovers");
  test.setTimeout(STILLNESS_TEST_MS);
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  openForm("dev-menu");
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("changed"));
  await openStream(page);
  const asked = question(page, "dev-menu");
  await expect(asked).toBeVisible({ timeout: ROW_WAIT_MS });
  // The card is made twice (the gateway's own), and a row whose question hera words again reads the new words where
  // it stands, and waits (J100): the row is followed once that is over.
  await page.waitForTimeout(SECOND_WORD_MS);
  const id = (await asked.getAttribute("data-item")) ?? "";
  const row = rowOf(page, id), first = rowButton(row, "answer:1");
  // hera's own item, as it serves it whole to the item's screen, which is then left.
  await open(page, row);
  await expect.poll(() => seen.responses("GET", "/v1/items/" + id).length, "the item was read whole").toBeGreaterThan(0);
  const heras = seen.responses("GET", "/v1/items/" + id).at(-1)?.json;
  await backToTheStream(page);
  // The same item as hera will not hold it: under another title, with the digest that is that version's own, and
  // one revision on. It comes with the page's next sync, as an event that the sync brings beside hera's own: the
  // page draws it, and keeps it only for as long as this profile lasts.
  const changed = objectOf((await underTheTitle(heras, LATER))["item"]);
  const later = { ...changed, rev: Number(changed["rev"]) + 1 };
  const shown = await digestOf({ item: later });
  expect(shown, "the digest of the changed version is another than hera's").not.toBe(await digestOf(heras));

  // J selects the question's row, its menu is opened by More, and the pointer comes to rest on its first answer.
  const selected = page.locator('[data-testid="row"][data-selected="true"]'), rows = await page.getByTestId("row").count();
  for (let presses = 0; presses < rows; presses += 1) {
    if ((await selected.count()) === 1 && (await selected.getAttribute("data-item")) === id) break;
    await page.keyboard.press("j");
  }
  await expect(row).toHaveAttribute("data-selected", "true");
  // The list was drawn anew as the item's screen went: its rows have stood for the list's settle time before the pointer comes.
  await waitedOut(page, LIST_SETTLE_MS);
  await row.hover();
  await row.getByTestId("row-more").click();
  await expect(row.getByTestId("row-menu")).toBeVisible();
  // A page that is hidden and shown, as when John comes back to its tab, syncs anew, and its list stands as it
  // stood (his word of 2026-12-03; src/core/stream/stable.ts): with nothing changed, the row stands in it, its menu
  // open as he left it, and the key selection on it.
  await setVisibility(page, "hidden");
  await setVisibility(page, "visible");
  await live(page);
  await expect(row).toBeVisible();
  await expect(row.getByTestId("row-menu")).toBeVisible();
  await expect(row).toHaveAttribute("data-selected", "true");
  // Escape shuts the menu, and the row's More has the focus again, the row selected still: the change below is of a
  // row with no menu open, as it was while a page shown again shut one.
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("row-menu")).toHaveCount(0);
  await expect(row).toHaveAttribute("data-selected", "true");
  // A Positron row that another case left in the list loses its text as the page is hidden and has it back as the
  // page is shown, taller by its line and its options: every row is then held for the list's settle time (J82), as
  // one that has just come to its place, its menu and the selection untouched. That wait is no part of this case.
  await waitedOut(page, LIST_SETTLE_MS);
  // The pointer comes to rest on the row's first answer, in the list as it stands.
  await row.hover();
  // The point is taken once the list stands.
  let point = { x: 0, y: 0 };
  await expect(async () => {
    point = await middleOf(first);
    await page.mouse.move(point.x, point.y);
    expect(await buttonAt(row, point)).toEqual({ action: "answer:1", ...LIVE });
  }).toPass({ timeout: ACT_WAIT_MS });

  // The page's clock stands. Hidden and shown once more, the page's sync now brings the changed version, and the
  // row reads it at once.
  const end = await alter(page, "**/v1/sync*", (answer) => {
    const sync = objectOf(answer);
    const events: unknown = sync["events"];
    return { ...sync, events: [...(Array.isArray(events) ? events : []), { seq: sync["next"], at: sync["server_time"], type: "item", data: later }] };
  });
  await stopClock(page);
  await setVisibility(page, "hidden");
  await setVisibility(page, "visible");
  await expect(row.getByTestId("row-title")).toHaveText(LATER, { timeout: LIVE_WAIT_MS });
  // The row that stood is a row of what was (John's word of 2026-12-03; src/core/stream/stable.ts): where the pointer
  // rests its answer stands as it stood, disabled, under the words it had; and the item's own row, with the changed
  // version's words, is at the list's end. Until that day the row read the changed version where it stood, and took
  // a press again once CHANGED_SETTLE_MS had passed.
  const was = page.locator('[data-testid="row"][data-was="' + id + '"]');
  await expect(was).toHaveCount(1);
  await expect(was.getByTestId("row-stale")).toHaveText(L.rowChanged);
  await expect(page.getByTestId("row-menu")).toHaveCount(0);
  expect(await buttonAt(was, point), "the answer under the pointer, of the row of what was").toEqual({ action: "answer:1", disabled: true, busy: null });
  expect(await buttonAt(row, point), "no button of the item's own row stands under the pointer").toBeNull();
  // The selection is followed once the drawing is painted, a frame later, which under the stopped clock is let pass:
  // the key selection made on the row before is dropped, and a digit does nothing. A press where the pointer rests
  // sends nothing, now and at any later time.
  await letPass(page, FRAMES_MS);
  await expect(selected).toHaveCount(0);
  await page.keyboard.press("1");
  await pressAtRest(page);
  await page.waitForTimeout(NOTHING_SENT_MS);
  await letPass(page, CHANGED_SETTLE_MS);
  await pressAtRest(page);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(await buttonAt(was, point), "the row of what was takes nothing, whatever time has passed").toEqual({ action: "answer:1", disabled: true, busy: null });
  expect(itemWrites(seen), "nothing was written by a press on the row of what was").toEqual([]);

  // The item's row at the end answers as it reads, once it has stood its settle time and the pointer has come to it:
  // the answer carries the digest of the changed version, which hera does not hold and refuses. An answer under the
  // digest of the version before, which is hera's own, would have been taken.
  point = await middleOf(rowButton(row, "answer:1"));
  expect(await buttonAt(row, point), "the item's row waits no more").toEqual({ action: "answer:1", ...LIVE });
  // The key selection that the change dropped is not back by itself: a digit writes nothing, however often it is
  // pressed, until J or K has selected a row again.
  await page.keyboard.press("1");
  await page.keyboard.press("1");
  await page.waitForTimeout(NOTHING_SENT_MS);
  await expect(selected, "no row is selected since the change").toHaveCount(0);
  expect(itemWrites(seen), "a digit after the settle time, no row selected since the change").toEqual([]);
  const refused = { status: 409, json: expect.objectContaining({ error: expect.objectContaining({ code: "item_changed" }) }) };
  await page.mouse.move(point.x, point.y);
  await page.mouse.move(point.x + 3, point.y + 2);
  await pressAtRest(page);
  await expect.poll(() => seen.responses("POST", write(id, "answer")), { timeout: WRITE_WAIT_MS }).toEqual([refused]);
  // hera counts the refusal toward its breaker: it is reset before the next write of the run.
  resetBreaker();
  const byClick = expect.objectContaining({ choice: "1", path: "screen", display_digest: shown });
  expect(seen.bodies("POST", write(id, "answer"))).toEqual([byClick]);
  expect(itemWrites(seen)).toEqual([write(id, "answer")]);

  // The refused row is back in the list, as it read. J, or K, selects it again, and the digit then answers it as it
  // reads: by the keyboard's path, under the digest of the changed version, which hera refuses as it refused the click's.
  await expect(row.getByTestId("row-title")).toHaveText(LATER);
  for (let presses = 0; presses < rows; presses += 1) {
    if ((await selected.count()) === 1 && (await selected.getAttribute("data-item")) === id) break;
    await page.keyboard.press("j");
  }
  await expect(row).toHaveAttribute("data-selected", "true");
  await page.keyboard.press("1");
  await expect.poll(() => seen.responses("POST", write(id, "answer")), { timeout: WRITE_WAIT_MS }).toEqual([refused, refused]);
  resetBreaker();
  expect(seen.bodies("POST", write(id, "answer"))).toEqual([byClick, expect.objectContaining({ choice: "1", path: "keyboard", display_digest: shown })]);
  expect(itemWrites(seen)).toEqual([write(id, "answer"), write(id, "answer")]);
  expect(paneText("dev-menu"), "nothing of a refused answer reached the pane, whose menu stands").toContain(MENU_OPEN);
  await end();
  // hera's two 409s are the test's own doing.
  await expect.poll(() => guard.console.filter((line) => line === CONFLICT_LINE), "the browser's line for each of hera's 409s").toHaveLength(2);
  expect(takeLines(guard, CONFLICT_LINE)).toBe(2);
});

// A Positron row that is drawn of its first line alone, its text away, takes its text where it stands when the text
// comes (J100, as before J91): its line and its answers come into the row, which is the same row of the same item,
// and no second row is made for it. Until 2026-12-03 the row was shorter while its text was away and grew when it
// came, and every row under it moved twice; since then a row that was drawn whole keeps its box meanwhile
// (src/ui/look/keptBox.ts; e2e/still.spec.ts holds that through every frame), so the text comes into the box the
// row had, and the row is no taller for it. The integration pass of J82 found a row taking a press at once that had come to stand elsewhere as
// another grew, and every row that stays is held whenever a row grows (src/core/stream/stillness.ts). The page is
// hidden and shown, as when John comes back to its tab, with the rows' text held back: the list stands
// (src/core/stream/stable.ts, `purged`), each row at its place, the Positron row of its first line alone where it
// stood. The pointer comes to rest on the answer of a row that stands above it, and the text is let go:
// the Positron row reads its text where it stood, in the box it had; the row under the pointer has not moved, and waits all
// the same, as every row does when one grows, and takes no press until its time has passed; and a digit on the
// Positron row, the focus in it, only selects it while its words are new.
// Answered, the poll is gone, and the Positron row comes up: its answers take nothing for its settle time; after
// it, one press answers it.
test("aPositronRowsTextComesIntoItsRowAndEveryRowWaitsItsSettleTime", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a pointer that hovers");
  test.setTimeout(STILLNESS_TEST_MS);
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("positron"));
  const typed = { prose: typedIn("dev-prose"), positron: typedIn("dev-positron") };
  // The Positron session's question, which stands in the list before the test's own poll is asked: the poll is
  // then the newer of the two, and stands over the Positron row once his Refresh has sorted the list (J94).
  const id = "ask:" + declare("dev-positron", ["--ask", "Keep the fixture shard as it is?", ...KEEP_OR_NOT, "--blocking"]);
  scan();
  // The rows' reads of Positron text, each of which waits for what the test holds it back by at that time, if anything.
  let holding: Promise<void> | null = null, reads = 0;
  await page.route((url) => url.pathname === "/v1/items" && url.searchParams.has("ids"), async (route) => {
    reads += 1;
    if (holding !== null) await holding;
    await route.continue();
  });
  await openStream(page);
  const row = rowOf(page, id);
  // The Positron row is drawn whole.
  await expect(answersOf(row)).not.toHaveCount(0, { timeout: ROW_WAIT_MS });
  // A routine poll of the test's own, which comes at the list's end. hera says a question just declared at one
  // revision and then at the next, seconds later: the rows are left until hera has said both of each.
  const underId = "ask:" + declare("dev-prose", ["--ask", "Keep the fixture row over the shard's?", ...KEEP_OR_NOT, "--blocking"]);
  scan();
  const under = rowOf(page, underId);
  await expect(under).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(rowButton(under, "answer:A")).toBeVisible();
  await page.waitForTimeout(SECOND_WORD_MS);
  await expect(answersOf(row)).not.toHaveCount(0, { timeout: ROW_WAIT_MS });
  expect(await sectionOf(under), "the section the declared poll came in").toBe("new");
  // The page loaded anew opens the list sorted, the poll in its section, over the Positron row (J91, J94): a list
  // that stands is sorted by nothing (his word of 2026-12-03; src/core/stream/stable.ts).
  await openListAnew(page);
  await expect(under).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(answersOf(row)).not.toHaveCount(0, { timeout: ROW_WAIT_MS });

  // The page is hidden and shown: the Positron text is gone, and it is asked for again, and held back. The list
  // stands, each row at its place, the Positron row a Positron item's, of its first line alone, with no answer.
  let letGo: () => void = () => undefined;
  holding = new Promise<void>((resolve) => { letGo = resolve; });
  const before = reads;
  await setVisibility(page, "hidden");
  await setVisibility(page, "visible");
  await live(page);
  await expect(under).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(row.getByTestId("row-title")).toHaveText("Positron item", { timeout: ROW_WAIT_MS });
  await expect(answersOf(row)).toHaveCount(0);
  await expect.poll(() => reads, { message: "the row's text is asked for again", timeout: ROW_WAIT_MS }).toBeGreaterThan(before);
  await expect.poll(async () => [await sectionOf(under), await sectionOf(row)], { message: "the sections of the declared poll and of the Positron row", timeout: ROW_WAIT_MS })
    .toEqual(["questions", "questions"]);
  const tops = await rowTops(page, [underId, id]);
  expect((tops[underId] ?? 0) < (tops[id] ?? 0), "the declared poll stands over the Positron row").toBe(true);
  await row.scrollIntoViewIfNeeded();
  // The Positron row's own control takes the focus, and the row with it the key selection, while it reads no text
  // yet: whatever the focus scrolls, it scrolls now.
  const control = row.getByTestId("row-open");
  await control.focus();
  await expect(row).toHaveAttribute("data-selected", "true");
  // The pointer comes to rest on the declared poll's first answer, and the page's clock is stopped once every row
  // has stood for the list's settle time.
  await under.hover();
  const point = await middleOf(rowButton(under, "answer:A"));
  await page.mouse.move(point.x, point.y);
  await stopClock(page);
  await letPass(page, LIST_SETTLE_MS);
  expect(await buttonAt(under, point), "the declared poll's answer, under the pointer").toEqual({ action: "answer:A", ...LIVE });
  const stood = await rowTops(page, [underId]), withheld = await row.boundingBox();
  if (withheld === null) throw new Error("the Positron row is not drawn");

  // The text comes into the row where it stands: one row of the item, at the top and of the height it had, with its line and its
  // answers, and nothing greyed beside it.
  holding = null;
  letGo();
  await expect(answersOf(row)).not.toHaveCount(0, { timeout: ROW_WAIT_MS });
  await expect(row.getByTestId("row-title")).toHaveText("dev-positron");
  await expect(page.locator('[data-testid="row"][data-item="' + id + '"]'), "one row of the Positron item").toHaveCount(1);
  const whole = await row.boundingBox();
  if (whole === null) throw new Error("the Positron row is not drawn");
  expect([Math.round(whole.y), Math.round(whole.height)], "the Positron row's top and its height, which are those it had while its text was away").toEqual([Math.round(withheld.y), Math.round(withheld.height)]);
  // The row under the pointer has not moved. It waits all the same, as every row that stays does when a row grows.
  expect(await rowTops(page, [underId]), "the declared poll, where it stood").toEqual(stood);
  expect(await buttonAt(under, point), "the declared poll's answer, held while a row grew").toEqual({ action: "answer:A", ...WAITING });
  // The focus is in the Positron row still, whose words came that instant: a digit only selects it. Nothing is
  // written, and no item is opened.
  await expect(control).toBeFocused();
  await page.keyboard.press("1");
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(itemWrites(seen), "a digit inside the wait of the row whose text has just come").toEqual([]);
  await expect(page.getByTestId("item")).toHaveCount(0);
  await expect(row).toHaveAttribute("data-selected", "true");
  // The selection brings its row into view, taller as it now is, which may scroll the list: the pointer is brought
  // to the poll's answer where that stands now, by a real move, a few pixels aside and back. Where the list did
  // not scroll, as in Firefox, the answer stands where the pointer already rests, and a pointer that has not moved
  // since another row grew is the still pointer of the guard's own rule, whose click is taken only REST_MS after
  // the row came to rest and is refused with a notice before (src/core/stream/stillness.ts, `takes`). The page's
  // clock stands, so the rows wait still, and a press there answers nothing; once the list's settle time has
  // passed, one press answers the poll. The row is gone (J100).
  await rowButton(under, "answer:A").hover();
  const again = await middleOf(rowButton(under, "answer:A"));
  await page.mouse.move(again.x + 3, again.y + 2);
  await page.mouse.move(again.x, again.y);
  expect(await buttonAt(under, again), "the declared poll's answer, inside the wait still").toEqual({ action: "answer:A", ...WAITING });
  await pressAtRest(page);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(itemWrites(seen), "a press inside the wait answered nothing").toEqual([]);
  await letPass(page, LIST_SETTLE_MS);
  expect(await buttonAt(under, again), "the declared poll waits no more").toEqual({ action: "answer:A", ...LIVE });
  await pressAtRest(page);
  await expect.poll(() => seen.responses("POST", write(underId, "answer")).map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  await expect(under).toHaveCount(0);
  // The Positron row came up as the row above it left: its answers are drawn waiting, as those of a row that has
  // just come to its place.
  const own = await middleOf(rowButton(row, "answer:A"));
  expect(await buttonAt(row, own), "the Positron row's answer, which has just come to its place").toEqual({ action: "answer:A", ...WAITING });

  // Once the row's wait has passed (LIST_SETTLE_MS), and after a real move of the pointer over it, a press answers
  // the Positron row with the option that stands there.
  await letPass(page, LIST_SETTLE_MS);
  const now = await middleOf(rowButton(row, "answer:A"));
  expect(await buttonAt(row, now), "the row waits no more").toEqual({ action: "answer:A", ...LIVE });
  await page.mouse.move(now.x + 3, now.y + 2);
  await pressAtRest(page);
  await expect.poll(() => seen.responses("POST", write(id, "answer")).map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  expect(seen.bodies("POST", write(underId, "answer"))).toEqual([expect.objectContaining({ choice: "A", path: "screen" })]);
  expect(seen.bodies("POST", write(id, "answer"))).toEqual([expect.objectContaining({ choice: "A", path: "screen" })]);
  expect(itemWrites(seen)).toEqual([write(underId, "answer"), write(id, "answer")]);
  // Each session takes its one answer in its pane.
  await page.clock.resume();
  await typedOnce("dev-prose", typed.prose, KEPT);
  await typedOnce("dev-positron", typed.positron, KEPT);
});

// No row comes under a pointer at rest when the list's last row leaves at his press. Where the list is longer than
// its scroller and scrolled to its end, the last row's answer takes that row out; a browser then brings a scroller
// back by what its content lacks, and until 2026-12-03 the row above came down so, to stand where the answered one
// stood, its answer under the pointer. The closing end-to-end pass of W2 found a press of its own there answering
// that other question, and the coordinator's ruling Q8b held it by the wait: whenever a row leaves the list, every
// row that stays waits as one that has just come to its place. Now the list keeps its extent when a row he dealt
// with leaves it (src/ui/look/extent.ts): the scroller stands, the row above stands where it stood, and where the
// pressed answer stood there is the room at the list's foot and no row. The wait is as it was, and is read here on
// the row above at its own place.
// Since J82 a section's newest row stands first and the questions are the list's first section: so the list is
// filtered to the polls of the fleet's own group, dev-menu's and one the test declares, which are then its only
// rows and its last, the one right above the other, whichever came first; and each row's answers are its option
// buttons, under its lines.
test("noRowSlidesUnderAPointerAsTheListsLastRowLeavesAtHisPress", async ({ fresh, guard, browserName }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a pointer that hovers");
  test.setTimeout(STILLNESS_TEST_MS);
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  await answerDialogInThePane();
  openForm("dev-menu");
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("slid"));
  const typed = typedIn("dev-prose");
  // A routine poll of the test's own beside dev-menu's question: the two polls of the fleet's own group.
  const asked = "ask:" + declare("dev-prose", ["--ask", "Keep the fixture list where it is?", ...KEEP_OR_NOT]);
  scan();
  await openStream(page);
  const menu = question(page, "dev-menu");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(rowOf(page, asked)).toBeVisible({ timeout: ROW_WAIT_MS });
  // hera says a question just asked a second time, seconds later, and a row whose words change waits where it
  // stands for its settle time, which under a stopped clock never ends: the rows are left until hera has said both.
  await page.waitForTimeout(SECOND_WORD_MS);
  const menuId = (await menu.getAttribute("data-item")) ?? "";
  // The list is filtered to those two, so that they are its last rows whatever else the fleet says meanwhile, and
  // the steward's question, the oldest of the polls, is no row of it.
  await page.getByTestId("filter-open").click();
  await page.locator('[data-testid="filter-kind"][data-kind="poll"]').check();
  await page.getByTestId("filter-group").selectOption({ label: "dev-fleet" });
  await page.getByTestId("filter-done").click();
  await expect(page.getByTestId("filter-sheet")).toHaveCount(0);
  await expect(page.getByTestId("row")).toHaveCount(2, { timeout: ROW_WAIT_MS });
  const [upperId = "", lowerId = ""] = await page.getByTestId("row").evaluateAll((all) => all.map((one) => one.getAttribute("data-item") ?? ""));
  expect([upperId, lowerId].sort(), "the two polls are the list's rows, and so its last").toEqual([asked, menuId].sort());
  const upper = rowOf(page, upperId), lower = rowOf(page, lowerId);
  // The first option of each, by its key: the answer pressed below.
  const key = (id: string): string => (id === menuId ? "1" : "A");
  const upperAnswer = rowButton(upper, "answer:" + key(upperId)), lowerAnswer = rowButton(lower, "answer:" + key(lowerId));
  await expect(upperAnswer).toBeVisible();
  await expect(lowerAnswer).toBeVisible();
  // A window so short that the list is longer than its scroller, which is then at its end.
  await shortenedToScrollPast(page, lower);
  const scrolledBy = await toTheListsEnd(page);
  const leaves = await lower.boundingBox(), above = await upperAnswer.boundingBox(), pressed = await lowerAnswer.boundingBox();
  if (leaves === null || above === null || pressed === null) throw new Error("the two rows are not drawn");
  expect(scrolledBy, "a scroller with nothing held would come back by the whole height of the row that leaves").toBeGreaterThanOrEqual(leaves.height);
  // The point of the second row's answer at which the first row's answer would stand, had the scroller come back by that height.
  const from = Math.max(pressed.y, above.y + leaves.height), to = Math.min(pressed.y + pressed.height, above.y + leaves.height + above.height);
  expect(to - from, "the two answers stand at the same place, one after the other").toBeGreaterThan(8);
  const left = Math.max(pressed.x, above.x), right = Math.min(pressed.x + pressed.width, above.x + above.width);
  expect(right - left, "the two answers begin at the same place in their rows").toBeGreaterThan(8);
  const point = { x: (left + right) / 2, y: (from + to) / 2 };

  // The page's clock stands. The pointer crosses the first row on its way to the second's answer, and presses it.
  await stopClock(page);
  await letPass(page, LIST_SETTLE_MS);
  await upper.hover();
  const crossed = await middleOf(upperAnswer);
  await page.mouse.move(crossed.x, crossed.y);
  await lower.hover();
  // The scroller stands at its end, where a hover may have moved it from, and the pointer comes to the point.
  expect(await toTheListsEnd(page)).toBe(scrolledBy);
  await page.mouse.move(point.x, point.y);
  expect(await buttonAt(lower, point), "the last row's answer, under the pointer").toEqual({ action: "answer:" + key(lowerId), ...LIVE });
  await pressAtRest(page);
  await expect(lower).toHaveCount(0);
  await expect.poll(() => itemWrites(seen)).toEqual([write(lowerId, "answer")]);
  // The scroller stands where it stood, and the first row with it: its answer is where it was, and where the pressed
  // one stood, under the pointer at rest, there is no button of its and no row, but the room the list holds at its foot.
  expect(await scrollerOf(page).evaluate((one) => one.scrollTop), "the scroller, after the last row left").toBe(scrolledBy);
  const stays = await upperAnswer.boundingBox();
  expect([Math.abs((stays?.x ?? Number.NaN) - above.x) <= 0.5, Math.abs((stays?.y ?? Number.NaN) - above.y) <= 0.5], "the first row's answer stands where it stood: " + JSON.stringify([above, stays])).toEqual([true, true]);
  expect(await buttonAt(upper, point), "the first row's button where the pressed answer stood").toBeNull();
  expect(await page.evaluate(({ x, y }) => {
    const at = document.elementFromPoint(x, y);
    return { row: at?.closest('[data-testid="row"]')?.getAttribute("data-item") ?? null, room: at?.classList.contains("stream-held") ?? false };
  }, point), "what stands where the pressed answer stood").toEqual({ row: null, room: true });
  // The row that stayed waits as one that has just come to its place (Q8b), at its own place; and a press where the
  // pointer rests answers nothing, inside that wait and after it.
  const own = await middleOf(upperAnswer);
  expect(await buttonAt(upper, own), "the answer of the row that stayed, inside its wait").toEqual({ action: "answer:" + key(upperId), ...WAITING });
  await pressAtRest(page);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(itemWrites(seen), "a press where the answered row stood answered nothing").toEqual([write(lowerId, "answer")]);
  await expect(upper).toBeVisible();
  await letPass(page, LIST_SETTLE_MS);
  expect(await buttonAt(upper, own), "the row waits no more").toEqual({ action: "answer:" + key(upperId), ...LIVE });
  await pressAtRest(page);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(itemWrites(seen), "a press where the answered row stood answered nothing, the wait over").toEqual([write(lowerId, "answer")]);
  // His pointer brought to the row that stayed, and pressed there: that answers it.
  await page.mouse.move(own.x, own.y);
  await pressAtRest(page);
  await expect.poll(() => itemWrites(seen)).toEqual([write(lowerId, "answer"), write(upperId, "answer")]);
  expect(seen.bodies("POST", write(lowerId, "answer"))).toEqual([expect.objectContaining({ choice: key(lowerId), path: "screen" })]);
  expect(seen.bodies("POST", write(upperId, "answer"))).toEqual([expect.objectContaining({ choice: key(upperId), path: "screen" })]);
  await expect.poll(() => seen.responses("POST", "/answer").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202, 202]);

  // Each session takes its one answer in its pane.
  await page.clock.resume();
  await paneHolds("dev-menu", STRICT_TAKEN);
  await typedOnce("dev-prose", typed, KEPT);
  expect(itemWrites(seen)).toHaveLength(2);
  await takeSelectReports(guard, browserName, 1);
});

// No step of the undo strip moves a row (the ruling Q25; J95). After an answer from the list the undo strip comes,
// with the bar of its hold, loses its Undo and its bar when the hold ends, turns into the outcome, and empties:
// under 700 it stood between the list's bar and its scroller, and each of those steps moved every row under the
// finger, with no drawing of the list and so no wait; Q25 laid it over the foot of the list's pane. Since J95 it
// stands in the foot band, a room of one height that is there always, under the list's scroller on a phone and at
// the detail's foot from 700, and over no row. Two answers, one for each order of the steps: the hold ended by
// hera's own word, and by the page's tick before hera's receipt has come.
test("theUndoStripMovesNoRowWhateverBecomesOfIt", async ({ fresh, guard, browserName }, info) => {
  test.setTimeout(STILLNESS_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  await answerDialogInThePane();
  // A full swipe commits the recommended option, and a session's own call marks none: dev-menu declares a question that does.
  await answerMenuInThePane();
  const typedMenu = typedIn("dev-menu");
  declare("dev-menu", ["--ask", "Keep the fixture policy as it is?", ...KEEP_OR_NOT, "--recommended", "A", "--blocking"]);
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("strip"));
  const typed = typedIn("dev-prose");
  // A routine poll of the test's own beside dev-menu's question, each with an option that a full swipe commits.
  const asked = "ask:" + declare("dev-prose", ["--ask", "Keep the fixture strip off the rows?", ...KEEP_OR_NOT, "--recommended", "A", "--blocking"]);
  scan();
  await openStream(page);
  const menu = question(page, "dev-menu");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(rowOf(page, asked)).toBeVisible({ timeout: ROW_WAIT_MS });
  // hera says a question just asked a second time, seconds later, and a row is held for a moment at each version
  // of its item, which under a stopped clock never ends: the rows are left until hera has said both.
  await page.waitForTimeout(SECOND_WORD_MS);
  const menuId = (await menu.getAttribute("data-item")) ?? "";
  // Beside a detail, the strip stands in the band at the detail's foot, under the item's screen: the steward's
  // item is opened there, so that its options are measured too, and stays there through both answers. It is no
  // row of the Inbox since J125 (John's word of 2026-12-03), so it is opened by the link to its tag, which loads
  // the page anew; until that day it was a third row of the list, which stayed, and was opened from it.
  if (!phone) {
    await openByLink(page, STEWARD_QUESTION);
    await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
    await expect(rowOf(page, asked)).toBeVisible({ timeout: ROW_WAIT_MS });
  }
  // The list is filtered to its polls, so that nothing the fleet says meanwhile comes to it: the two that are answered.
  await page.getByTestId("filter-open").click();
  await page.locator('[data-testid="filter-kind"][data-kind="poll"]').check();
  await page.getByTestId("filter-done").click();
  await expect(page.getByTestId("filter-sheet")).toHaveCount(0);
  await expect(page.getByTestId("row")).toHaveCount(2, { timeout: ROW_WAIT_MS });
  const rows = page.getByTestId("row"), scroller = scrollerOf(page), line = page.getByTestId("strip-line"), undo = page.getByTestId("strip-undo");
  // Empty, the strip is in the page still, a status that nothing hides from a reader's software, which is told of a
  // line that comes into a region it already knows; and it has no height.
  const region = page.getByRole("status").and(page.getByTestId("strip"));
  await expect(region).toHaveCount(1);
  expect(await region.boundingBox(), "the empty strip's box").toEqual(expect.objectContaining({ height: 0 }));
  if (phone) {
    // A window so short that the list's second row stands across the foot of its scroller, right over the foot
    // band: rows stand as near to the strip as rows can.
    const second = await rows.nth(1).boundingBox(), frame = await scroller.boundingBox(), size = page.viewportSize();
    if (second === null || frame === null || size === null) throw new Error("the list is not drawn");
    const height = Math.max(LEAST_WINDOW_PX, Math.floor(size.height - (frame.y + frame.height - (second.y + second.height / 2))));
    expect(height, "the list's second row stands above the foot of the window as it is").toBeLessThan(size.height);
    await page.setViewportSize({ width: size.width, height });
    await expect.poll(() => page.evaluate(() => window.innerHeight)).toBe(height);
    await expect.poll(() => scroller.evaluate((one) => one.clientHeight), "the scroller of a shorter window").toBeLessThan(frame.height);
  }

  // One answer, from the row of the item `id`: by a full swipe on a phone, and by the row's own button of the key
  // `key` under a pointer. With `ahead`, the page's clock is run past the hold's end before hera has ended the hold.
  const answer = async (id: string, key: string, ahead: boolean): Promise<{ states: Stood[]; atItsEnd: { foot: number; strip: number } | null }> => {
    const row = rowOf(page, id);
    let atItsEnd: { foot: number; strip: number } | null = null;
    // The page's clock stands, every row having stood at its place for the list's settle time (LIST_SETTLE_MS).
    await stopClock(page);
    await letPass(page, LIST_SETTLE_MS);
    const stood = await watchWhatStands(page);
    if (phone) {
      const width = (await row.boundingBox())?.width ?? 0;
      const lift = await swipe(row, 40, Math.ceil(width * 0.6) + 8);
      await expect(row.getByTestId("swipe-label")).toBeVisible();
      await lift();
    } else {
      await row.hover();
      await rowButton(row, "answer:" + key).click();
    }
    // The strip comes with its Undo and the bar of its hold, which it has from the tap (John's word of 2026-12-02); and hera takes the answer, and
    // says when its hold ends. The page's clock is run on only from there: run while the answer was still on its way, as it was until 2026-12-04,
    // it stood further past the hold's end than the strip keeps a write's line (AFTER_HOLD_MS) by the time hera had said that end, the line went
    // at its first tick, and the strip stood empty until the outcome came (webkit-desktop, two runs in three: the strip's steps read EBLELLE).
    await expect(row).toHaveCount(0);
    await expect(undo).toBeVisible();
    await expect(page.getByTestId("strip").locator("progress")).toBeVisible({ timeout: WRITE_WAIT_MS });
    await expect.poll(() => seen.responses("POST", write(id, "answer")).map((one) => one.status), { message: "hera's word of the answer's hold", timeout: WRITE_WAIT_MS }).toEqual([202]);
    if (phone && (await rows.count()) > 0) {
      // The list is brought to its end, where its last row's foot and the strip's top are read, the strip at its
      // tallest; it is then put back where it was, and nothing was read of it meanwhile. It is read while a row is
      // left: the second answer takes the list's last one (until J125 the steward's question stood there as a third).
      await stood.pause(true);
      const before = await scroller.evaluate((one) => one.scrollTop);
      await toTheListsEnd(page);
      atItsEnd = { foot: await page.getByTestId("row").last().evaluate((one) => one.getBoundingClientRect().bottom),
        strip: await page.getByTestId("strip").evaluate((one) => one.getBoundingClientRect().top) };
      await scroller.evaluate((one, to) => { one.scrollTop = to; }, before);
      await expect.poll(() => scroller.evaluate((one) => one.scrollTop)).toBe(before);
      await stood.pause(false);
    }
    // The hold ends: by the page's own tick, or by hera's word. The strip keeps its line without the Undo, then holds the outcome, then nothing.
    if (ahead) await untilTheUndoHasGone(page);
    else await expect(undo).toHaveCount(0, { timeout: WRITE_WAIT_MS });
    await expect(line).toHaveText(RECORDED, { timeout: RECORDED_WAIT_MS });
    await expect(undo).toHaveCount(0);
    await untilTheStripIsEmpty(page);
    await page.clock.resume();
    return { states: await stood.all(), atItsEnd };
  };

  // What the states of one answer must hold (J100, J95): the row of `id` left at the press, which is the one step
  // that moves a row: what stood above it stands where it stood, and the rows under it came up together, by the
  // height it took out of the list. From then on no row moved, nor an option of the item's screen at any time; the
  // strip went through each of its steps, and at each stood inside the foot band, never taller than the band's room
  // and never above its top; the band stood where it stood; and the strip stood over no row at any state. And the
  // list brought to its end stood clear of the strip: its scroller ends above the band.
  const held = ({ states, atItsEnd }: { states: readonly Stood[]; atItsEnd: { foot: number; strip: number } | null }, id: string, variant: string): void => {
    const [first] = states, left = states.findIndex((state) => !(id in state.rows)), gone = states[left];
    if (first === undefined || gone === undefined || left < 1) throw new Error(variant + ": the row of " + id + " did not leave: " + JSON.stringify(states));
    const said = variant + ", of " + JSON.stringify(states);
    const at = first.rows[id] ?? 0, under = (name: string): boolean => name !== "tools" && (first.rows[name] ?? 0) > at;
    expect(moved(first.rows, Object.fromEntries(Object.entries(gone.rows).filter(([name]) => !under(name)))), said + ": what stood above the row that left").toEqual([]);
    const came = Object.entries(gone.rows).filter(([name]) => under(name)).map(([name, top]) => top - (first.rows[name] ?? 0));
    for (const by of came) {
      expect(Math.abs(by - (came[0] ?? 0)), said + ": the rows under the row that left came up together").toBeLessThanOrEqual(STILL_PX);
      expect(by, said + ": the rows under the row that left came up").toBeLessThan(0);
    }
    states.forEach((state, turn) => {
      const about = said + ": state " + String(turn) + " (" + state.strip + ")";
      expect(moved(turn < left ? first.rows : gone.rows, state.rows), about + ", its rows").toEqual([]);
      expect(moved(first.options, state.options), about + ", the item's options").toEqual([]);
      expect([state.under, state.reached], about + ", the rows the strip stands over, and what a press reaches of them").toEqual([[], []]);
      expect(state.stripHeight, about + ", the strip against the band's room").toBeLessThanOrEqual(state.footRoom + STILL_PX);
      if (state.strip !== "E") expect(state.stripFoot - state.stripHeight, about + ", the strip's top against the band's").toBeGreaterThanOrEqual(state.bandTop - STILL_PX);
      expect([state.bandTop, state.footRoom], about + ", the band's top and its room").toEqual([first.bandTop, first.footRoom]);
      expect(state.scrolled, about + ", its scroller").toBe(first.scrolled);
    });
    expect(first.footRoom, said + ": the band keeps a room").toBeGreaterThan(0);
    // Since John's word of 2026-12-02 (the page flickers as he presses its buttons) the strip has its bar from the tap, and is not empty between the
    // hold's end and the outcome: its own line stands there, without the Undo, until the outcome takes its place. So it is never an Undo without a
    // bar, U, and never empty, E, between its first drawing and its last.
    expect(states.map((state) => state.strip).join(""), said + ": the strip's steps").toMatch(/^E+B+L+E+$/);
    if (atItsEnd !== null) expect(atItsEnd.foot, said + ": the list's last row, brought to the list's end, ends above the strip").toBeLessThanOrEqual(atItsEnd.strip + STILL_PX);
  };

  const byWord = await answer(menuId, "A", false);
  if (phone) expect(byWord.atItsEnd, "the list's end, read under the strip of the first answer while the poll's row stood in it").not.toBeNull();
  held(byWord, menuId, "the hold ended by hera's word");
  held(await answer(asked, "A", true), asked, "the hold ended by the page's tick");
  expect(seen.bodies("POST", write(menuId, "answer"))).toEqual([expect.objectContaining({ choice: "A", path: phone ? "swipe" : "screen" })]);
  expect(seen.bodies("POST", write(asked, "answer"))).toEqual([expect.objectContaining({ choice: "A", path: phone ? "swipe" : "screen" })]);
  await expect.poll(() => seen.responses("POST", "/answer").map((one) => one.status), { timeout: WRITE_WAIT_MS }).toEqual([202, 202]);
  expect(itemWrites(seen)).toHaveLength(2);

  // Each session takes its one answer in its pane.
  await typedOnce("dev-menu", typedMenu, KEPT);
  await typedOnce("dev-prose", typed, KEPT);
  await takeSelectReports(guard, browserName, 1);
});

// How tall a window is in which the item's panel offers its Context button, and stands with the context behind it:
// a pixel under the client's own measure of a short window (src/ui/item/ItemScreen.tsx).
const SHORT_WINDOW_PX = 479;

// With the item's context behind its button, no step of the undo strip moves an option (the ruling Q29). In a
// short window, as a phone's on its side, or at the large size of type, the panel takes the item's pane and flows
// from its top, and the strip stood in flow right above it: its coming pushed the question and every option down,
// and each of its later steps let them up again, under the finger, with no change of what can be answered and so
// no wait. Since J95 the strip stands in the foot band, under the panel, a room that is there always, as tall as
// the strip at its tallest, and the panel's box never changes. Two answers of dev-menu's question beside a declared poll, in a window 479 px tall:
// one on the item's screen, which goes on to the poll at the tap (J104), under the strip of the answer just made; and one
// by the row's own button in the list, while the poll's item is open beside it. On a phone, 390 by 479, the item
// is the one pane and no list stands beside it: the first answer alone is made there. In every project the strip
// is held to the band at each of its steps, and the band to its place under the panel.
test("theUndoStripMovesNoOptionWhileTheItemsContextIsBehind", async ({ fresh, guard, browserName }, info) => {
  const phone = info.project.name.endsWith("-phone");
  test.setTimeout(STILLNESS_TEST_MS);
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  await answerDialogInThePane();
  openForm("dev-menu");
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("behind"));
  const size = page.viewportSize();
  if (size === null) throw new Error("the window has no size");
  await page.setViewportSize({ width: size.width, height: SHORT_WINDOW_PX });
  const typed = typedIn("dev-prose");
  // A routine poll of the test's own, declared after dev-menu's question was asked, so that it stands after it: the pass moves on to it.
  const asked = "ask:" + declare("dev-prose", ["--ask", "Keep the fixture panel where it is?", ...KEEP_OR_NOT, "--blocking"]);
  scan();
  await openStream(page);
  const menu = question(page, "dev-menu"), item = page.getByTestId("item"), line = page.getByTestId("strip-line"), undo = page.getByTestId("strip-undo");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(rowOf(page, asked)).toBeVisible({ timeout: ROW_WAIT_MS });
  // The list is filtered to those two: its polls, of the group the fleet's own sessions are in.
  await page.getByTestId("filter-open").click();
  await page.locator('[data-testid="filter-kind"][data-kind="poll"]').check();
  await page.getByTestId("filter-group").selectOption({ label: "dev-fleet" });
  await page.getByTestId("filter-done").click();
  await expect(page.getByTestId("row")).toHaveCount(2, { timeout: ROW_WAIT_MS });

  // One answer under the stopped clock, by `act`, and every state of the page from before it until its strip has emptied.
  const answered = async (act: () => Promise<void>): Promise<Stood[]> => {
    await expect(item).toHaveAttribute("data-context-behind", "true");
    await stopClock(page);
    await letPass(page, LIST_SETTLE_MS);
    const stood = await watchWhatStands(page);
    await act();
    await expect(undo).toBeVisible();
    await expect(page.getByTestId("strip").locator("progress")).toBeVisible({ timeout: WRITE_WAIT_MS });
    // The hold ends by hera's word; the strip keeps its line without the Undo, then holds the outcome, then nothing.
    await expect(undo).toHaveCount(0, { timeout: WRITE_WAIT_MS });
    await expect(line).toHaveText(RECORDED, { timeout: RECORDED_WAIT_MS });
    await untilTheStripIsEmpty(page);
    await page.clock.resume();
    return stood.all();
  };
  // What the states of one answer must hold: an item's panel, its question and each of its options stand, at
  // every state, where they stood at the first state that drew that item; and the strip went through each of its
  // steps. The item that stands is told by its options' keys: where his tap goes on to the next item (J104), that
  // one's panel starts under its own question, which takes its own lines (in chromium-phone dev-menu's takes two
  // and the poll's one, and the poll's panel stands 26 px higher than dev-menu's did: his tap's doing, no step's).
  const held = (states: readonly Stood[], way: string): void => {
    const said = way + ", of " + JSON.stringify(states.map((state) => ({ strip: state.strip, height: state.stripHeight, options: state.options })));
    const first: Record<string, Record<string, number>> = {};
    states.forEach((state, turn) => {
      const keys = Object.keys(state.options).filter((name) => name !== "panel" && name !== "question").sort().join(" ");
      const stood = (first[keys] ??= {});
      for (const [name, top] of Object.entries(state.options)) stood[name] ??= top;
      expect(moved(stood, state.options), said + ": state " + String(turn) + " (" + state.strip + "), the panel and its options").toEqual([]);
    });
    expect(Object.keys(first).filter((keys) => keys !== ""), said + ": options were drawn").not.toEqual([]);
    // Its steps are the ones the test above names: the bar stands from the tap, and a line stands from the hold's end until the outcome has gone.
    expect(states.map((state) => state.strip).join(""), said + ": the strip's steps").toMatch(/^E+B+L+E+$/);
    // The strip stands in the foot band, under the panel, and covers nothing of it: at every step it is no taller than the
    // band's room and its top is not above the band's, and the band's top is never above the panel's.
    const stoodIn = states.filter((state) => state.strip !== "E");
    expect(stoodIn.length, said + ": the strip stood").toBeGreaterThan(0);
    expect(stoodIn.filter((state) => state.stripHeight > state.footRoom + STILL_PX || state.stripFoot - state.stripHeight < state.bandTop - STILL_PX)
      .map((state) => [state.strip, state.stripHeight, state.stripFoot, state.footRoom, state.bandTop]), said + ": the states whose strip stood outside the band").toEqual([]);
    expect(states.filter((state) => state.options["panel"] !== undefined && state.bandTop < (state.options["panel"] ?? 0)).map((state) => [state.bandTop, state.options["panel"]]),
      said + ": the states whose band stood above the panel's top").toEqual([]);
    expect([...new Set(states.map((state) => state.bandTop))], said + ": the band's top, at every state").toHaveLength(1);
  };

  // On the item's screen: dev-menu's question is answered by its first option, and the screen goes on at the tap to the
  // declared poll (J104), the other row of the list: its panel and each of its options are held through each step of
  // the strip of the answer just made, from the first state that draws them.
  const menuId = await open(page, menu);
  held(await answered(async () => {
    await option(page, "1").click();
    await letPass(page, FRAMES_MS);
    await expect(item).toHaveAttribute("data-item", asked);
  }), "an answer on the item's screen");
  await expect.poll(() => itemWrites(seen)).toEqual([write(menuId, "answer")]);
  await paneHolds("dev-menu", STRICT_TAKEN);
  await expect(item).toHaveAttribute("data-item", asked);
  await expect(page.getByTestId("bar-next"), "no Next after an answer").toHaveCount(0);
  if (phone) {
    // The one pane has no list beside the item: the one answer was made, the poll's item stands open, and nothing was typed for it.
    await expect.poll(() => seen.responses("POST", "/answer").map((one) => one.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    expect(seen.bodies("POST", "/answer").map((body) => [member(body, "choice"), member(body, "path")])).toEqual([["1", "screen"]]);
    await expect(item).toHaveAttribute("data-item", asked);
    expect(typedIn("dev-prose"), "nothing was typed for the poll").toEqual(typed);
    await takeSelectReports(guard, browserName, 1);
    return;
  }
  await expect(rowOf(page, menuId)).toHaveCount(0, { timeout: ROW_WAIT_MS });

  // In the list, beside the open item: dev-menu asks again, and its new row is answered by its own button while the poll's item stands open.
  openForm("dev-menu");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  const againId = (await menu.getAttribute("data-item")) ?? "";
  await expect(item).toHaveAttribute("data-item", asked);
  held(await answered(async () => {
    await menu.hover();
    await rowButton(menu, "answer:1").click();
    await expect(rowOf(page, againId)).toHaveCount(0);
  }), "an answer in the list beside the open item");
  await expect.poll(() => itemWrites(seen)).toEqual([write(menuId, "answer"), write(againId, "answer")]);
  expect(seen.bodies("POST", "/answer").map((body) => [member(body, "choice"), member(body, "path")])).toEqual([["1", "screen"], ["1", "screen"]]);
  await expect.poll(() => seen.responses("POST", "/answer").map((one) => one.status), { timeout: WRITE_WAIT_MS }).toEqual([202, 202]);
  // The poll was answered by nothing: its item stands open, and its session's pane was typed nothing.
  await expect(item).toHaveAttribute("data-item", asked);
  expect(typedIn("dev-prose"), "nothing was typed for the poll").toEqual(typed);
  await takeSelectReports(guard, browserName, 1);
});

// The notice line moves no row either (the ruling Q25; J95). It stood in the list's pane between the freshness line
// and the scroller, in every layout, and took its room only while it had something to say: its coming and its
// going each moved every row; Q25 laid it over the top of the list. Since J95 it stands in the foot band, with the
// strip. A link that names no item brings the stream with the line `No item for that link.`, and no row with it;
// hera's answer to the link is held back until the page is watched, so that the line's coming is seen as its
// going is.
test("theNoticeLineMovesNoRowAsItComesAndGoes", async ({ page, guard }) => {
  await openStream(page);
  const rows = page.getByTestId("row"), notice = page.getByTestId("foot-band").getByTestId("stream-line");
  await expect(rows.first()).toBeVisible({ timeout: ROW_WAIT_MS });
  let measured: { plain: Stood; states: Stood[] } | null = null;
  for (let turn = 0; turn < NOTICE_TURNS && measured === null; turn += 1) {
    // The stream as it stands with no notice, in this window.
    await paced(page);
    await page.goto("/stream");
    await live(page);
    await expect(rows.first()).toBeVisible({ timeout: ROW_WAIT_MS });
    const plain = (await (await watchWhatStands(page)).all()).at(-1);
    if (plain === undefined) throw new Error("the stream was not read");
    // The link: hera's answer for its tag waits until the page is watched.
    let letGo: () => void = () => undefined;
    const heldBack = new Promise<void>((resolve) => { letGo = resolve; });
    const byTag = (url: URL): boolean => url.pathname === "/v1/items" && url.searchParams.has("tag");
    await page.route(byTag, async (route) => {
      await heldBack;
      await route.continue();
    });
    await paced(page);
    await page.goto("/item/" + NO_SUCH_TAG);
    await live(page);
    const stood = await watchWhatStands(page);
    letGo();
    await expect(notice).toHaveText(NO_ITEM_LINE, { timeout: LIVE_WAIT_MS });
    await expect(page).toHaveURL(/\/stream$/);
    await expect(notice).toHaveText("", { timeout: LIVE_WAIT_MS });
    const states = await stood.all();
    await page.unroute(byTag);
    // hera's 404 for the tag is the test's own doing.
    await expect.poll(() => guard.console, "the browser's line for hera's 404").toContain(NOT_FOUND_LINE);
    expect(takeLines(guard, NOT_FOUND_LINE)).toBe(1);
    // A measurement stands only where the list was made up of the same rows throughout, in their order and each
    // of its height: a row that the fleet brought, took, moved or wrote anew meanwhile moves the others by itself.
    if (states.every((state) => state.made === "" || state.made === plain.made)) measured = { plain, states };
  }
  if (measured === null) throw new Error("the fleet changed the list's rows in each of " + String(NOTICE_TURNS) + " measurements");
  const { plain, states } = measured, said = "of " + JSON.stringify([plain, ...states]);
  const drawn = states.filter((state) => state.made !== "");
  // The line came, with its height, and went; and the rows stood drawn both with it and without it.
  expect(drawn.some((state) => state.notice === NO_ITEM_LINE && state.noticeHeight > 0), "the notice stood, " + said).toBe(true);
  expect(drawn.at(-1)?.notice, "the notice went, " + said).toBe("");
  drawn.forEach((state, turn) => {
    const about = said + ": state " + String(turn) + " (" + (state.notice === "" ? "no notice" : "the notice") + ")";
    // Each row stands where it stands in the stream with no notice; the notice stands over no row, in the band,
    // no taller than the band's room; and the band stands where it stands with no notice.
    expect(moved(plain.rows, state.rows), about + ", its rows").toEqual([]);
    expect(state.under, about + ", the rows the notice stands over").toEqual([]);
    expect(state.noticeHeight, about + ", the notice against the band's room").toBeLessThanOrEqual(state.footRoom + STILL_PX);
    expect([state.bandTop, state.footRoom], about + ", the band's top and its room").toEqual([plain.bandTop, plain.footRoom]);
  });
});

// How many rows the long list of a test is given (support/page.ts, longStream), and how many of them, one after
// another, K must have brought into view from above before the case of the section heads is content.
const LONG_ROWS = 30;
const BROUGHT = 3;
// The reason of a refusal of the test's own (C0.6), longer than the four lines a notice shows on a phone: the
// notice of it is taller than a run's heading by more than a finger's reach.
const TALL_LINE = "Too many requests: wait 30 s. The fixture's own refusal goes on from here for as long as the four lines of a notice are, "
  + "and then for a little longer, so that the notice over the list stands taller than a run's heading, and a row of the list stands under it alone.";
// How far inside the notice, at the least, the tap that must be the notice's is made, in CSS pixels: WebKit gave a
// tap that far inside no click at all, where one a pixel and a half inside went to the control nearest the finger.
// And how far inside an edge of the notice or of the strip a tap at that edge is made.
const REACH_PX = 16;
const EDGE_PX = 1.5;
// The stream's route.
const STREAM_URL = /\/stream$/;
// For how many steps of FRAMES_MS a test moves the stopped clock towards the end of a hold of HOLD_S: the hold's
// length, the second by which the stopped clock stands ahead of hera's, and the session's tick, a second, that ends it.
const HOLD_STEPS = (HOLD_S + 3) * 1_000 / FRAMES_MS;

// What the strip's place holds at one moment: what `data-holding` says of the strip, null for no word; whether it
// holds a line; and what a press at the point `at` of the window would reach, `strip` for the strip or a part of
// it, the id of the item whose row it is, or `other`.
interface Place { holding: string | null; line: boolean; reached: string }
function placeAt(page: Page, at: { x: number; y: number }): Promise<Place> {
  return page.evaluate((point) => {
    const strip = document.querySelector('[data-testid="strip"]'), hit = document.elementFromPoint(point.x, point.y);
    const row = hit?.closest('[data-testid="row"][data-item]') ?? null;
    return {
      holding: strip?.getAttribute("data-holding") ?? null, line: (strip?.querySelector('[data-testid="strip-line"]') ?? null) !== null,
      reached: hit !== null && strip?.contains(hit) === true ? "strip" : row?.getAttribute("data-item") ?? "other",
    };
  }, at);
}

// In the page, from now on: what took each press, in order, as `<event>@<what>`, for a pointer or a finger coming
// down and for a click: the test id of what the event landed on or in, after the id of the item whose row that
// stands in, where it stands in one, and before what `data-action` says of it, where it is one of a row's own
// buttons. The function given back takes what was noted so far out of the list.
async function notePresses(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const taken: string[] = [];
    Reflect.set(window, "e2ePressesTaken", taken);
    for (const type of ["pointerdown", "touchstart", "mousedown", "click"]) window.addEventListener(type, (event) => {
      const on = event.target instanceof Element ? event.target.closest("[data-testid]") : null;
      const row = on?.closest('[data-testid="row"][data-item]')?.getAttribute("data-item") ?? null, action = on?.getAttribute("data-action") ?? null;
      taken.push(type + "@" + (row === null ? "" : row + "/") + (on?.getAttribute("data-testid") ?? "nothing") + (action === null ? "" : "/" + action));
    }, true);
  });
  return () => page.evaluate(() => {
    const kept: unknown = Reflect.get(window, "e2ePressesTaken");
    return Array.isArray(kept) ? kept.splice(0).map(String) : [];
  });
}

// A press aimed at the strip's Undo as the hold ends reaches no row (the parity pass, Task 18; the first of the
// plan's failure modes; J95). On a phone the strip was laid over the foot of the list, and its Undo goes by the
// page's clock or by hera's word, never by John's hand: the strip emptied, an empty strip has no box, and a press
// that came a moment late landed on the row under it, and opened it; a second one could then land on an option.
// Since J95 the strip stands in the foot band, under the list's scroller, where no row can stand: whatever a tap
// at the Undo's point finds, the Undo, the strip that keeps its box for SETTLE_MS after it, or the empty band, it
// is no row. The list is long, so that rows stand right over the band, and a declared poll at its head is
// answered by a swipe; the stopped clock is moved to the hold's end; a tap at the Undo's point lands on the strip,
// writes nothing and opens no row; and once the place is free, and the outcome has come and gone, a tap at the
// same point lands on the empty band, and opens and writes nothing either.
//
// And the strip is held to its edges, where WebKit took a tap from it (the first review of Task 18): a tap's
// click went to the row under the strip wherever the tap came within a finger's reach of the strip's edge and
// not on its Undo. So two taps more, each a pixel and a half inside an edge: on the strip's top edge over its
// line, while the Undo stands, and on the top edge of the box the Undo had, inside the settle time. Each is the
// strip's, opens no row and writes nothing; and no hold is undone, so none was the Undo's.
test("aPressAsTheHoldEndsReachesNoRow", async ({ fresh }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: a finger, and the foot band under the list");
  test.setTimeout(STILLNESS_TEST_MS);
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("ends"));
  const end = await longStream(page, LONG_ROWS);
  try {
    const typed = typedIn("dev-prose");
    // A routine poll of the test's own, with an option that a full swipe commits.
    const asked = "ask:" + declare("dev-prose", ["--ask", "Keep the fixture press off the rows?", ...KEEP_OR_NOT, "--recommended", "A", "--blocking"]);
    scan();
    await openStream(page, HOLD_S);
    const rows = page.getByTestId("row"), answered = rowOf(page, asked);
    await expect.poll(() => rows.count(), { message: "the rows of the long list", timeout: ROW_WAIT_MS }).toBeGreaterThanOrEqual(LONG_ROWS);
    await expect(answered).toBeVisible({ timeout: ROW_WAIT_MS });
    // hera says a question just declared at one revision and then at the next, seconds later, and a row drawn
    // anew for other words takes no swipe for a while: so the row is left until hera has said both (SECOND_WORD_MS).
    await page.waitForTimeout(SECOND_WORD_MS);
    await expect(answered).toBeVisible();
    const strip = page.getByTestId("strip"), line = page.getByTestId("strip-line"), undo = page.getByTestId("strip-undo"), item = page.getByTestId("item");

    // The page's clock stands, every row having stood at its place for the list's settle time, and the poll is answered by a full swipe.
    await stopClock(page);
    await letPass(page, LIST_SETTLE_MS);
    const lift = await swipe(answered, 40, Math.ceil(((await answered.boundingBox())?.width ?? 0) * 0.6) + 8);
    await expect(answered.getByTestId("swipe-label")).toBeVisible();
    await lift();
    await expect(answered).toHaveCount(0);
    // The strip stands with its Undo and the bar of its hold, hera having taken the answer, inside the foot band; and
    // no row of the list can be reached at the Undo's middle, nor anywhere in the band: the list's scroller ends above it.
    await expect(undo).toBeVisible();
    await expect(strip.locator("progress")).toBeVisible({ timeout: WRITE_WAIT_MS });
    const at = await middleOf(undo);
    // The Undo's own box, taken while it stands: its top edge is the nearest of its edges to an edge of the strip.
    // And the strip's and its line's: the strip's top edge over the middle of the line is far from the Undo.
    const box = await undo.boundingBox(), whole = await strip.boundingBox(), words = await line.boundingBox(), band = await page.getByTestId("foot-band").boundingBox();
    if (box === null || whole === null || words === null || band === null) throw new Error("the strip is not drawn with its line and its Undo, in the band");
    const edge = { x: at.x, y: box.y + EDGE_PX }, brim = { x: words.x + words.width / 2, y: whole.y + EDGE_PX };
    expect(box.x - brim.x, "how far the Undo stands from the tap on the strip's top edge").toBeGreaterThan(2 * REACH_PX);
    expect([whole.y >= band.y - STILL_PX, whole.y + whole.height <= band.y + band.height + STILL_PX], "the strip lies inside the band, of " + JSON.stringify({ whole, band })).toEqual([true, true]);
    // The list is brought to its end: its last rows stand right over the band, as near to the strip as a row can.
    await toTheListsEnd(page);
    const lastFoot = await page.getByTestId("row").last().evaluate((one) => one.getBoundingClientRect().bottom);
    expect(lastFoot, "the list's last row ends above the band").toBeLessThanOrEqual(band.y + STILL_PX);
    expect(await placeAt(page, at), "the strip with its Undo").toEqual({ holding: null, line: true, reached: "strip" });

    const taken = await notePresses(page);
    // A tap on the strip's top edge, a pixel and a half inside it, over the middle of the line and far from the
    // Undo, which stands: it is the strip's, and neither the row's under the strip nor the Undo's. WebKit gives a
    // tap's click to a control near the finger where what the finger is on takes no click, a control under it
    // among them (the notice's case, below), and gave this one to the row, which it opened: the strip ends a
    // finger's tap on its own ground, and no click comes of it (look/tapEnds.ts, tapTaken). Chromium gave the whole
    // touch to the row, whose control ends a pixel over the band, and the strip heard nothing: the strip's rule for
    // its pressed state keeps the touch with it (base.css, .foot-band > .strip:active). The page's clock stands and
    // hera's does not, so no time is spent here that the hold has not got: what the tap wrote is held with the
    // rest, below.
    await page.touchscreen.tap(brim.x, brim.y);
    const onTheBrim = await taken();
    await expect(page, "a tap on the strip's top edge, its Undo standing, opened a row, of " + JSON.stringify(onTheBrim)).toHaveURL(STREAM_URL);
    expect(onTheBrim.length, "the page took the tap on the strip's top edge").toBeGreaterThan(0);
    expect(onTheBrim.filter((one) => !one.endsWith("@strip")), "what took the tap on the strip's top edge besides the strip, of " + JSON.stringify(onTheBrim)).toEqual([]);

    // The hold ends: the clock is moved, a tenth of a second at a time, until the Undo has gone, by the page's own
    // tick or, where the machine was slow, by hera's word. Whichever ended it, less than SETTLE_MS of the page's
    // clock have passed since: a step at the most.
    for (let step = 0; step < HOLD_STEPS && (await undo.count()) > 0; step += 1) await letPass(page, FRAMES_MS);
    await expect(undo).toHaveCount(0);
    // A tap at the Undo's point; then the time in which the page takes it, which is the machine's and none of
    // the page's clock, and the frames in which an opened item would show: the page is at the stream, no item's
    // screen stands, nothing was written but the one answer, the strip took the tap, and the place is the
    // strip's still, which the tap came inside the time of.
    await page.touchscreen.tap(at.x, at.y);
    await page.waitForTimeout(NOTHING_SENT_MS);
    await letPass(page, FRAMES_MS);
    await expect(page, "a tap at the Undo's point as the hold ended opened a row").toHaveURL(STREAM_URL);
    await expect(item).toHaveCount(0);
    expect(itemWrites(seen), "a tap at the Undo's point as the hold ended").toEqual([write(asked, "answer")]);
    // The strip's own line stands there now, from the hold's end until the outcome (John's word of 2026-12-02), as wide as the strip once the Undo
    // has gone: the tap is the strip's where it came down on the strip or on that line of it.
    const inside = await taken();
    expect(inside.length, "the page took the tap").toBeGreaterThan(0);
    expect(inside.filter((one) => !one.endsWith("@strip") && !one.endsWith("@strip-line")), "what took the tap besides the strip, of " + JSON.stringify(inside)).toEqual([]);
    expect(await placeAt(page, at), "the strip's place inside its settle time").toEqual(expect.objectContaining({ holding: "true", reached: "strip" }));

    // And a tap at the top edge of the box the Undo had, a pixel and a half inside it, where the strip's own edge
    // is within a finger's reach and the list's last row ends right over it: the place is the strip's still, and
    // as far as the tap goes it is the strip's whole. WebKit gave this tap's click to a row under the strip, held
    // as the place was: the strip ends the tap as it ends the one above, so it opens no row here either, and
    // writes nothing.
    await page.touchscreen.tap(edge.x, edge.y);
    await page.waitForTimeout(NOTHING_SENT_MS);
    const atTheEdge = await taken();
    await expect(page, "a tap at the top edge of the Undo's box as the hold ended opened a row, of " + JSON.stringify(atTheEdge)).toHaveURL(STREAM_URL);
    expect(await placeAt(page, edge), "the strip's place at the tap on the top edge of the Undo's box").toEqual(expect.objectContaining({ holding: "true", reached: "strip" }));
    await letPass(page, FRAMES_MS);
    await expect(item).toHaveCount(0);
    expect(itemWrites(seen), "a tap at the top edge of the Undo's box as the hold ended").toEqual([write(asked, "answer")]);
    expect(atTheEdge.length, "the page took the tap at the edge").toBeGreaterThan(0);
    expect(atTheEdge.filter((one) => !one.endsWith("@strip")), "what took the tap at the edge besides the strip, of " + JSON.stringify(atTheEdge)).toEqual([]);

    // The settle time has had its rest: the place says so no longer, and where the strip holds no line, the
    // outcome not having come yet, a press at the point reaches the empty band, and no row.
    await letPass(page, SETTLE_MS);
    const free = await placeAt(page, at);
    expect(free.holding, "the strip's place after its settle time").toBeNull();
    if (!free.line) expect(free.reached, "what a press at the Undo's point reaches after the settle time").toBe("other");
    // The outcome comes, by hera's word, and goes, which holds nothing. A tap at the same point then lands on the
    // empty band: it opens no row and writes nothing.
    await expect(line).toHaveText(RECORDED, { timeout: RECORDED_WAIT_MS });
    await untilTheStripIsEmpty(page);
    expect(await placeAt(page, at), "the strip's place once the outcome has gone").toEqual({ holding: null, line: false, reached: "other" });
    await page.touchscreen.tap(at.x, at.y);
    await page.waitForTimeout(NOTHING_SENT_MS);
    await letPass(page, FRAMES_MS);
    await expect(page, "a tap at the same point once the band is empty").toHaveURL(STREAM_URL);
    await expect(item).toHaveCount(0);
    expect(itemWrites(seen)).toEqual([write(asked, "answer")]);
    expect(seen.bodies("POST", write(asked, "answer"))).toEqual([expect.objectContaining({ choice: "A", path: "swipe" })]);
    await expect.poll(() => seen.responses("POST", "/answer").map((one) => one.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    expect(seen.paths("DELETE"), "the holds undone: no tap was the Undo's").toEqual([]);

    // The poll's session takes its one answer in its pane.
    await page.clock.resume();
    await typedOnce("dev-prose", typed, KEPT);
  } finally {
    await end();
  }
});

// A press on the notice line reaches no row and no button of one (the ruling Q25; the parity pass, Task 18; J95).
// The notice was laid over the top of the list's scroller, over whatever row stood there. Since J95 it stands in
// the foot band, under the list's scroller, where no row can stand. Here the list is long and brought to its end,
// so that its last row ends right over the band; the notice is a link's that hera refuses for its rate, in the
// test's own words, long enough for the four lines a notice may show, which the band keeps to its own room, the
// notice scrolling in itself. The refusal waits until the page's clock stands, so that the line stands for as
// long as the test needs.
//
// And the notice is held to its edge, where this case found a fault of the product: a tap a pixel and a half
// inside the notice's edge is held to the same, that the notice took it and no row. WebKit, as Playwright builds
// it, gives a tap's click to a control near the finger where what the finger is on takes no click, and so opened
// a row under the notice; a tap sixteen pixels inside the notice made no click at all there, and Chromium gave
// either tap's click to the notice. The strip had the same fault, and the mend is the one rule of both: the
// notice ends a finger's tap on it, and no click comes of it, for the notice or for anything (look/tapEnds.ts,
// `tapTaken`; Notice.tsx). The edge is the notice's upper one now, the one a row is nearest to. So nothing but
// the notice takes either tap, by a finger coming down or by a click, in either engine; no row opens, and
// nothing is written.
test("aPressOnTheNoticeReachesNoRow", async ({ fresh, guard }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: a finger");
  test.setTimeout(STILLNESS_TEST_MS);
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("notice"));
  const end = await longStream(page, LONG_ROWS);
  const byTag = (url: URL): boolean => url.pathname === "/v1/items" && url.searchParams.has("tag");
  try {
    await openStream(page);
    const rows = page.getByTestId("row"), notice = page.getByTestId("foot-band").getByTestId("stream-line");
    await expect.poll(() => rows.count(), { message: "the rows of the long list", timeout: ROW_WAIT_MS }).toBeGreaterThanOrEqual(LONG_ROWS);
    // The link: the refusal of its tag's read, in hera's own form (C0.6), waits until the clock stands. A wait of
    // 30 s is past the few seconds after which the page would ask once more, so the one refusal is the link's end.
    let letGo: () => void = () => undefined;
    const heldBack = new Promise<void>((resolve) => { letGo = resolve; });
    await page.route(byTag, async (route) => {
      await heldBack;
      await route.fulfill({ status: 429, contentType: "application/json", body: JSON.stringify({ error: { code: "rate_limited", reason: TALL_LINE, args: {}, retry_after_s: 30 } }) });
    });
    await paced(page);
    await page.goto("/item/" + NO_SUCH_TAG);
    await live(page);
    await stopClock(page);
    letGo();
    await expect(notice).toHaveText(TALL_LINE, { timeout: LIVE_WAIT_MS });
    await expect(page).toHaveURL(STREAM_URL);
    await letPass(page, FRAMES_MS);
    await expect.poll(() => rows.count(), { message: "the rows of the long list under the notice", timeout: ROW_WAIT_MS }).toBeGreaterThanOrEqual(LONG_ROWS);
    // The refusal is the test's own doing.
    await expect.poll(() => guard.console, "the browser's line for the refusal").toContain(TOO_MANY_LINE);
    expect(takeLines(guard, TOO_MANY_LINE)).toBe(1);

    // The list is brought to its end: its last row ends right over the band, where the notice stands.
    await toTheListsEnd(page);
    const stood = await page.evaluate(() => {
      const over = document.querySelector('[data-testid="foot-band"] [data-testid="stream-line"]'), band = document.querySelector('[data-testid="foot-band"]');
      const last = [...document.querySelectorAll('[data-testid="row"]')].at(-1) ?? null;
      if (over === null || band === null || last === null) throw new Error("the list and its band are not drawn");
      const noticeBox = over.getBoundingClientRect(), bandBox = band.getBoundingClientRect();
      return {
        row: last.getBoundingClientRect().bottom, band: { top: bandBox.top, bottom: bandBox.bottom },
        notice: { top: noticeBox.top, bottom: noticeBox.bottom, middle: noticeBox.left + noticeBox.width / 2 },
      };
    });
    const said = "of " + JSON.stringify(stood);
    // The notice lies inside the band, however many lines its words need, and the list's last row ends above both.
    expect([stood.notice.top >= stood.band.top - STILL_PX, stood.notice.bottom <= stood.band.bottom + STILL_PX, stood.row <= stood.band.top + STILL_PX],
      "the notice inside the band, and the last row above it, " + said).toEqual([true, true, true]);
    // The middle of the notice: a finger's reach inside it.
    const top = stood.notice.top;
    const at = { x: stood.notice.middle, y: (stood.notice.top + stood.notice.bottom) / 2 };
    expect(Math.min(at.y - stood.notice.top, stood.notice.bottom - at.y), "how far inside the notice the tap is made, " + said).toBeGreaterThanOrEqual(REACH_PX);
    const standsAt = (point: { x: number; y: number }): Promise<string | null> =>
      page.evaluate((one) => document.elementFromPoint(one.x, one.y)?.closest("[data-testid]")?.getAttribute("data-testid") ?? null, point);
    expect(await standsAt(at), "what stands at the point of the tap, " + said).toBe("stream-line");

    // The tap; then the time in which the page takes it, which is the machine's and none of the page's clock, and
    // the frames in which an opened item would show: the notice took it, no row and no button of one; the page is
    // at the stream, no item's screen stands, nothing was written, and no item was read whole.
    const reads = seen.paths("GET").filter((path) => path.startsWith("/v1/items/")).length, taken = await notePresses(page);
    await page.touchscreen.tap(at.x, at.y);
    await page.waitForTimeout(NOTHING_SENT_MS);
    await letPass(page, FRAMES_MS);
    const landed = await taken();
    expect(landed.length, "the page took the tap").toBeGreaterThan(0);
    expect(landed.filter((one) => !one.endsWith("@stream-line")), "what took the tap besides the notice, of " + JSON.stringify(landed) + ", " + said).toEqual([]);
    await expect(page, "a tap on the notice opened a row").toHaveURL(STREAM_URL);
    await expect(page.getByTestId("item")).toHaveCount(0);
    await expect(notice).toHaveText(TALL_LINE);
    expect(itemWrites(seen), "a tap on the notice").toEqual([]);
    expect(seen.paths("GET").filter((path) => path.startsWith("/v1/items/")).length, "the items read whole after the tap").toBe(reads);

    // And a tap at the notice's upper edge, a pixel and a half inside it, still on the notice and within a finger's
    // reach of the list's last row, where WebKit gave such a tap's click to a row and Chromium the whole touch
    // (look/tapEnds.ts; base.css, .foot-band > .notice:active): the notice took it, and nothing
    // else; no button of a row took it, no row opened, nothing was written, and no item was read whole.
    const edge = { x: at.x, y: top + EDGE_PX };
    expect(await standsAt(edge), "what stands at the notice's upper edge, " + said).toBe("stream-line");
    await page.touchscreen.tap(edge.x, edge.y);
    await page.waitForTimeout(NOTHING_SENT_MS);
    await letPass(page, FRAMES_MS);
    const atTheEdge = await taken();
    expect(atTheEdge.length, "the page took the tap at the notice's upper edge").toBeGreaterThan(0);
    expect(atTheEdge.filter((one) => one.includes("-action")), "the buttons of a row that took the tap at the notice's edge, of " + JSON.stringify(atTheEdge)).toEqual([]);
    expect(atTheEdge.filter((one) => !one.endsWith("@stream-line")), "what took the tap at the notice's upper edge besides the notice, of " + JSON.stringify(atTheEdge) + ", " + said).toEqual([]);
    await expect(page, "a tap at the notice's upper edge opened a row").toHaveURL(STREAM_URL);
    await expect(page.getByTestId("item")).toHaveCount(0);
    await expect(notice).toHaveText(TALL_LINE);
    expect(itemWrites(seen), "a tap at the notice's upper edge").toEqual([]);
    expect(seen.paths("GET").filter((path) => path.startsWith("/v1/items/")).length, "the items read whole after the tap at the notice's upper edge").toBe(reads);

    // The clock runs again.
    await page.clock.resume();
  } finally {
    await page.unroute(byTag);
    await end();
  }
});

// The list's selected row against the heading of its own run, at one moment: the row's item; how far the list's
// scroller is scrolled; where the row's box begins and where its run's heading ends, in the window; whether that
// heading stands at the scroller's top, where it stays while its run is under it; and whether a press a pixel
// under the row's top edge reaches the row. Null while no row of a run is selected.
interface Selected { item: string; scrolled: number; top: number; headFoot: number; headStays: boolean; reached: boolean }
function selectedStands(page: Page): Promise<Selected | null> {
  return page.evaluate(() => {
    const row = document.querySelector('[data-testid="stream"] [data-testid="row"][data-selected="true"]');
    // The heading of the row's run: the last head before it in the stream's one list.
    let head = row?.closest(".stream-list > li") ?? null;
    while (head !== null && !head.classList.contains("run-head")) head = head.previousElementSibling;
    const scroller = row?.closest(".scroll") ?? null;
    if (row === null || scroller === null || head === null) return null;
    const box = row.getBoundingClientRect(), over = head.getBoundingClientRect(), hit = document.elementFromPoint(box.left + box.width / 2, box.top + 1);
    return {
      item: row.getAttribute("data-item") ?? "", scrolled: scroller.scrollTop, top: box.top, headFoot: over.bottom,
      headStays: Math.abs(over.top - scroller.getBoundingClientRect().top) < 1, reached: hit !== null && row.contains(hit),
    };
  });
}

// A row that K brings into view from above stands clear of its run's heading (the parity pass, Task 18; W4's
// record for the Fleet, as parked for the stream). A run's heading stays at the top of the list's scroller while
// its run is under it, and a row brought into view was brought flush with the scroller's top, under that heading:
// the keys counted it as seen, and a digit then answered a row whose first line John could not read. The scroller
// brings a row to under the heading's height now. A long list, its last row given the focus, which selects it and
// brings the list to its end; then K, a row at a time, until three rows in turn were brought into view from above.
test("aRowBroughtIntoViewFromAboveIsClearOfItsSectionHead", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a keyboard");
  test.setTimeout(STILLNESS_TEST_MS);
  const { page } = await pairIn(fresh, uniqueName("clear"));
  const end = await longStream(page, LONG_ROWS);
  try {
    await openStream(page);
    const rows = page.getByTestId("row");
    await expect.poll(() => rows.count(), { message: "the rows of the long list", timeout: ROW_WAIT_MS }).toBeGreaterThanOrEqual(LONG_ROWS);
    await rows.last().getByTestId("row-open").focus();
    await expect(rows.last()).toHaveAttribute("data-selected", "true");
    expect((await selectedStands(page))?.scrolled ?? 0, "how far the list stands from its top with its last row selected").toBeGreaterThan(0);
    const brought: Selected[] = [];
    for (let press = 0; press < LONG_ROWS && brought.length < BROUGHT; press += 1) {
      const before = await selectedStands(page);
      if (before === null) throw new Error("no row of the list is selected");
      await page.keyboard.press("k");
      await expect.poll(async () => (await selectedStands(page))?.item ?? before.item, "the row K selects after " + before.item).not.toBe(before.item);
      const now = await selectedStands(page);
      if (now !== null && now.scrolled < before.scrolled) brought.push(now);
    }
    const said = "of " + JSON.stringify(brought);
    expect(brought.length, "the rows K brought into view from above, " + said).toBe(BROUGHT);
    for (const one of brought) {
      expect(one.headStays, "the run's heading stays at the scroller's top over " + one.item + ", " + said).toBe(true);
      expect(one.top, "where the row of " + one.item + " begins, against its run's heading's foot, " + said).toBeGreaterThanOrEqual(one.headFoot);
      expect(one.reached, "a press at the top of the row of " + one.item + " reaches it, " + said).toBe(true);
    }
  } finally {
    await end();
  }
});

// On a phone the second press is a second swipe (the rulings Q8, Q8b and Q26; the closing review's n1 and n6). The
// first row's answer brings the row under it up beneath the thumb, and a swipe there is aimed at the row that stood
// there a moment before: released inside the list's settle time it sends nothing; begun inside it and lifted after
// it, it sends nothing either, since a finger's aim is fixed as it comes down; and the row shows no label for
// either, so that the screen says so. A swipe begun once the row has stood for its settle time answers it, once.
test("aSwipeBegunInsideTheListsSettleTimeSendsNothing", async ({ fresh, guard, browserName }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: a finger");
  test.setTimeout(STILLNESS_TEST_MS);
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  await answerDialogInThePane();
  // A full swipe commits the recommended option, and a session's own call marks none: dev-menu declares a question that does.
  await answerMenuInThePane();
  const typedMenu = typedIn("dev-menu");
  declare("dev-menu", ["--ask", "Keep the fixture policy as it is?", ...KEEP_OR_NOT, "--recommended", "A", "--blocking"]);
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("swipe"));
  const typed = typedIn("dev-prose");
  // A routine poll of the test's own beside dev-menu's question, each with an option that a full swipe commits.
  const asked = "ask:" + declare("dev-prose", ["--ask", "Keep the fixture thumb where it is?", ...KEEP_OR_NOT, "--recommended", "A", "--blocking"]);
  scan();
  await openStream(page);
  const menu = question(page, "dev-menu");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(rowOf(page, asked)).toBeVisible({ timeout: ROW_WAIT_MS });
  // hera says a question just asked a second time, seconds later, and a row whose words change waits where it
  // stands for its settle time, which under a stopped clock never ends: the rows are left until hera has said both.
  await page.waitForTimeout(SECOND_WORD_MS);
  const menuId = (await menu.getAttribute("data-item")) ?? "";
  // The list is filtered to those two, so that the one stands right above the other, whichever came first: its
  // polls, of the group the fleet's own sessions are in.
  await page.getByTestId("filter-open").click();
  await page.locator('[data-testid="filter-kind"][data-kind="poll"]').check();
  await page.getByTestId("filter-group").selectOption({ label: "dev-fleet" });
  await page.getByTestId("filter-done").click();
  await expect(page.getByTestId("filter-sheet")).toHaveCount(0);
  await expect(page.getByTestId("row")).toHaveCount(2, { timeout: ROW_WAIT_MS });
  const [upperId = "", lowerId = ""] = await page.getByTestId("row").evaluateAll((all) => all.map((one) => one.getAttribute("data-item") ?? ""));
  expect([upperId, lowerId].sort(), "the two polls under the filter").toEqual([asked, menuId].sort());
  const upper = rowOf(page, upperId), lower = rowOf(page, lowerId), label = lower.getByTestId("swipe-label");
  // The option that a full swipe commits on either row, by its key.
  const key = "A";
  const full = Math.ceil(((await upper.boundingBox())?.width ?? 0) * 0.6) + 8;

  // The page's clock stands from here on, every row having stood at its place for the list's settle time
  // (LIST_SETTLE_MS). The first row is answered by a full swipe, and the row under it comes up to its place.
  await stopClock(page);
  await letPass(page, LIST_SETTLE_MS);
  // The first row waits no more as the finger comes down. A wait of it that began under the stopped clock, by a
  // row that the fleet took, brought or wrote anew meanwhile, never ends by itself, and a swipe inside it shows no
  // label: so the stopped clock is let pass once more for such a wait, twice at the most, and this line says first
  // where the row still waits.
  const first = rowButton(upper, "answer:" + key);
  for (let turn = 0; turn < 2 && !(await first.isEnabled()); turn += 1) await letPass(page, CHANGED_SETTLE_MS);
  await expect(first, "the first row waits no more before it is swiped").toBeEnabled();
  let lift = await swipe(upper, 40, full);
  await expect(upper.getByTestId("swipe-label")).toBeVisible();
  await lift();
  await expect(upper).toHaveCount(0);
  const one = [write(upperId, "answer")];
  await expect.poll(() => itemWrites(seen)).toEqual(one);
  await expect(rowButton(lower, "answer:" + key), "the row that came up waits").toBeDisabled();

  // The same swipe at once on the row that came up, released inside its settle time: nothing.
  const labels: number[] = [];
  lift = await swipe(lower, 40, full);
  await expect(lower).toHaveAttribute("data-swiping", "true");
  labels.push(await label.count());
  await lift();
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(itemWrites(seen), "a swipe released inside the settle time sent nothing").toEqual(one);
  // And again, begun inside the settle time and lifted once the row waits no more: nothing either.
  lift = await swipe(lower, 40, full);
  await expect(lower).toHaveAttribute("data-swiping", "true");
  labels.push(await label.count());
  await letPass(page, LIST_SETTLE_MS);
  await expect(rowButton(lower, "answer:" + key), "the row waits no more").toBeEnabled();
  labels.push(await label.count());
  await lift();
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(itemWrites(seen), "a swipe begun inside the settle time and lifted after it sent nothing").toEqual(one);
  await expect(lower).toBeVisible();
  // Neither swipe showed the name of an answer that its release would not send.
  expect(labels, "the labels shown by the swipes that began inside the settle time").toEqual([0, 0, 0]);

  // A swipe begun now names what it commits, and answers the row, once.
  lift = await swipe(lower, 40, full);
  await expect(label).toBeVisible();
  await lift();
  await expect.poll(() => itemWrites(seen)).toEqual([...one, write(lowerId, "answer")]);
  expect(seen.bodies("POST", write(upperId, "answer"))).toEqual([expect.objectContaining({ choice: key, path: "swipe" })]);
  expect(seen.bodies("POST", write(lowerId, "answer"))).toEqual([expect.objectContaining({ choice: key, path: "swipe" })]);
  await expect.poll(() => seen.responses("POST", "/answer").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202, 202]);

  // Each session takes its one answer in its pane.
  await page.clock.resume();
  await typedOnce("dev-menu", typedMenu, KEPT);
  await typedOnce("dev-prose", typed, KEPT);
  expect(itemWrites(seen)).toHaveLength(2);
  await takeSelectReports(guard, browserName, 1);
});

// How many presses of Tab a test makes at the most on its way from one control to another.
const TAB_MOST = 12;

// Whether `row` stands in the box of the list's scroller: `in` where the box holds it whole, `out` where it holds
// nothing of it, `across` where one of its edges cuts the row.
async function standsInTheList(page: Page, row: Locator): Promise<"in" | "out" | "across"> {
  const box = await scrollerOf(page).boundingBox(), found = await row.boundingBox();
  if (box === null || found === null) throw new Error("the row or the list is not drawn");
  if (found.y + found.height <= box.y || found.y >= box.y + box.height) return "out";
  return found.y >= box.y - 1 && found.y + found.height <= box.y + box.height + 1 ? "in" : "across";
}

// Whether `control` has the focus now.
function hasFocus(control: Locator): Promise<boolean> {
  return control.evaluate((one) => one === document.activeElement);
}

// A digit writes from the stream only while the focus is inside the selected row and that row is within the
// scroller's box (the ruling Q4; cases 6 and 7 of the reviews' list): the selection is where John last put it, and
// what a digit would answer is the row he sees with the focus on it. With the focus on a control outside every row,
// the Filter's button, a digit only selects; with the selected row wheeled out of the list's scroller, the first
// digit brings it back and the second answers it, once; and a row that takes the focus by Tab takes the selection,
// so that a digit then answers that row, and nothing goes to the row that was selected before.
test("aDigitWritesFromTheStreamOnlyWithTheFocusInTheSelectedRowAndTheRowInView", async ({ page, profile, guard, browserName }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a keyboard");
  test.setTimeout(STILLNESS_TEST_MS);
  await answerDialogInThePane();
  openForm("dev-menu");
  const typed = typedIn("dev-prose");
  // A routine poll of the test's own beside dev-menu's question: the two polls of the fleet's own group.
  const asked = "ask:" + declare("dev-prose", ["--ask", "Keep the fixture keys on their row?", ...KEEP_OR_NOT, "--blocking"]);
  scan();
  const seen = watch(profile.context);
  await openStream(page, HOLD_S);
  const menu = question(page, "dev-menu");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(rowOf(page, asked)).toBeVisible({ timeout: ROW_WAIT_MS });
  const menuId = (await menu.getAttribute("data-item")) ?? "";
  // The list is filtered to those two, each a routine row that the digit 1 answers, and the steward's question is no
  // row of it. The filter is the list's own panel here, which filters as its controls are set: the two rows are read
  // while it stands.
  await page.getByTestId("filter-open").click();
  await page.locator('[data-testid="filter-kind"][data-kind="poll"]').check();
  await page.getByTestId("filter-group").selectOption({ label: "dev-fleet" });
  await expect(page.getByTestId("row")).toHaveCount(2, { timeout: ROW_WAIT_MS });
  const [upperId = "", lowerId = ""] = await page.getByTestId("row").evaluateAll((all) => all.map((one) => one.getAttribute("data-item") ?? ""));
  expect([upperId, lowerId].sort(), "the two polls under the filter").toEqual([asked, menuId].sort());
  const upper = rowOf(page, upperId), lower = rowOf(page, lowerId), filter = page.getByTestId("filter-open");
  const upperControl = upper.getByTestId("row-open"), lowerControl = lower.getByTestId("row-open");
  // The option that the digit 1 answers on each row: dev-menu's own 1, and the declared poll's first letter.
  const first = (id: string): string => (id === menuId ? "1" : "A");

  // J selects the first row and gives it the focus, and the row keeps it though J comes at once after the panel's
  // Done, with nothing awaited between: the screen gives the focus back to the Filter's button only once the page is
  // painted, a frame after the panel shut, and a J inside that frame must not lose the focus to that button while the
  // selection stays on the row (seen once in a whole run, where this test's J came in that frame). The focus then
  // goes back by Tab to the Filter's button, outside every row, and the selection stays: a digit there only selects,
  // the row has the focus again, and nothing is sent.
  await page.getByTestId("filter-done").click();
  await page.keyboard.press("j");
  await expect(upper).toHaveAttribute("data-selected", "true");
  await expect(upperControl).toBeFocused();
  for (let presses = 0; presses < TAB_MOST && !(await hasFocus(filter)); presses += 1) await page.keyboard.press("Shift+Tab");
  await expect(filter).toBeFocused();
  await expect(upper).toHaveAttribute("data-selected", "true");
  await page.keyboard.press("1");
  await expect(upperControl).toBeFocused();
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(itemWrites(seen), "a digit with the focus on the Filter's button sent nothing").toEqual([]);

  // The window is made so short that the list is longer than its scroller, and J selects the second row there:
  // the row takes the focus and is brought into the scroller's box, so that the list stands away from its top.
  const size = page.viewportSize();
  if (size === null) throw new Error("the window has no size");
  await page.setViewportSize({ width: size.width, height: LEAST_WINDOW_PX });
  await expect.poll(() => page.evaluate(() => window.innerHeight)).toBe(LEAST_WINDOW_PX);
  await page.keyboard.press("j");
  await expect(lower).toHaveAttribute("data-selected", "true");
  await expect(lowerControl).toBeFocused();
  const offset = (): Promise<number> => scrollerOf(page).evaluate((one) => one.scrollTop);
  await expect.poll(() => standsInTheList(page, lower), "the selected row, in the list's box before the wheel").toBe("in");
  expect(await offset(), "the list stands away from its top before the wheel").toBeGreaterThan(0);
  // The list is wheeled to its top, and the selected row, the focus still in it, is out of the scroller's box. The
  // wheel's scroll is awaited by what it does to the list, which is why the list stands away from its top first:
  // `mouse.wheel` returns once the wheel's event is sent, and Chromium scrolled the list as much as half a second
  // after it. Over a list that stood at its top already, as this one did while the window was made short after the
  // J, the offset read 0 before the wheel had done anything, and the wheel's scroll then came after the first
  // digit had brought the row back, and wheeled it out again: the second digit found the row out of the box and
  // rightly only selected it, and nothing was sent (seen in the whole run of 2026-11-22, and again in runs of this
  // test alone).
  const box = await scrollerOf(page).boundingBox();
  if (box === null) throw new Error("the list is not drawn");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  // One turn of the wheel scrolls a list by no more than about a page of it in Firefox, however long the turn (seen
  // 2026-12-02: 145 px of a box of 191 for a turn of 3,600), and by the whole turn in the other engines. So the wheel
  // is turned until the list stands at its top, each turn awaited by what it does to the list and then until the list
  // stands still, so that no turn's scroll comes after the digits below.
  for (let turns = 0, at = await offset(); at > 0; turns += 1) {
    expect(turns, "the turns of the wheel that bring the list to its top").toBeLessThan(WHEEL_TURNS_MOST);
    await page.mouse.wheel(0, -4 * size.height);
    await expect.poll(offset, "the list wheeled toward its top").toBeLessThan(at);
    for (let read = await offset(); ; read = at) {
      await page.waitForTimeout(WHEEL_STILL_MS);
      at = await offset();
      if (at === read) break;
    }
  }
  await expect.poll(offset, "the list wheeled to its top").toBe(0);
  expect(await standsInTheList(page, lower), "the selected row, wheeled away").toBe("out");
  await expect(lowerControl).toBeFocused();
  // The first digit sends nothing and brings the row back; the second answers it, once, by the keyboard's path.
  await page.keyboard.press("1");
  await expect.poll(() => standsInTheList(page, lower), "the selected row is brought back into the list's box").toBe("in");
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(itemWrites(seen), "a digit on a selected row that was out of view sent nothing").toEqual([]);
  await expect(lower).toHaveAttribute("data-selected", "true");
  await page.keyboard.press("1");
  await expect.poll(() => itemWrites(seen)).toEqual([write(lowerId, "answer")]);
  expect(seen.bodies("POST", write(lowerId, "answer"))).toEqual([expect.objectContaining({ choice: first(lowerId), path: "keyboard" })]);
  // The answer is undone inside its hold, and the row is back under the first, in the window as it was.
  await expect.poll(() => seen.responses("POST", write(lowerId, "answer")).length, { timeout: WRITE_WAIT_MS }).toBe(1);
  const hold = member(seen.responses("POST", write(lowerId, "answer"))[0]?.json, "hold_id");
  await page.getByTestId("strip-undo").click();
  await expect(lower).toBeVisible({ timeout: WRITE_WAIT_MS });
  await expect.poll(() => seen.responses("DELETE", "/v1/holds/" + String(hold)), { timeout: WRITE_WAIT_MS })
    .toEqual([{ status: 200, json: expect.objectContaining({ state: "cancelled", target: lowerId }) }]);
  await page.setViewportSize(size);
  await expect.poll(() => page.evaluate(() => window.innerHeight)).toBe(size.height);

  // The first row is selected again, by J or K. Tab then goes through its own buttons onto the second row's
  // control: the row that takes the focus takes the selection, and a digit answers that row. Nothing goes to the first.
  const selected = page.locator('[data-testid="row"][data-selected="true"]');
  for (let presses = 0; presses < 4; presses += 1) {
    const now = (await selected.count()) === 0 ? null : await selected.getAttribute("data-item");
    if (now === upperId) break;
    await page.keyboard.press(now === lowerId ? "k" : "j");
  }
  await expect(upper).toHaveAttribute("data-selected", "true");
  await expect(upperControl).toBeFocused();
  for (let presses = 0; presses < TAB_MOST && !(await hasFocus(lowerControl)); presses += 1) await page.keyboard.press("Tab");
  await expect(lowerControl).toBeFocused();
  await expect(lower).toHaveAttribute("data-selected", "true");
  await expect(selected).toHaveCount(1);
  await page.keyboard.press("1");
  await expect.poll(() => itemWrites(seen)).toEqual([write(lowerId, "answer"), write(lowerId, "answer")]);
  await expect.poll(() => seen.responses("POST", "/answer").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202, 202]);
  expect(seen.bodies("POST", write(lowerId, "answer")).at(-1)).toEqual(expect.objectContaining({ choice: first(lowerId), path: "keyboard" }));
  expect(seen.bodies("POST", write(upperId, "answer")), "nothing went to the row that was selected before the focus moved").toEqual([]);
  await expect(upper).toBeVisible();

  // The second row's session takes its one answer in its pane, once its hold has ended.
  if (lowerId === menuId) await paneHolds("dev-menu", STRICT_TAKEN);
  else await typedOnce("dev-prose", typed, KEPT);
  expect(itemWrites(seen)).toHaveLength(2);
  await takeSelectReports(guard, browserName, 1);
});

// The keys that write from the stream's selected row: a digit and Y, which answer it or open it, and E, which marks it read.
const WRITING_KEYS: readonly string[] = ["1", "y", "e"];

// Case 10 of the reviews' list (the design, section 8: under an open sheet only Escape reaches the screen behind
// it; `covers` of src/core/stream/over.ts). A declared, routine poll's row is selected by J, which a digit answers
// and E marks read. With each of the three things that stand over the list open in turn, a digit, Y and E write
// nothing to any item and open none: the review of the answers not sent, a modal sheet, which holds dev-menu's
// answer given more than ten minutes ago offline; the filter's panel, with the focus where the panel put it and
// with the focus on the selected row itself, where a key would write were the panel not open; and the row's own
// menu, whose focus is inside the selected row. Escape shuts each. After the last, the menu's, the focus is on the
// row's More again, inside the selected row, and the same digit answers the row, once, by the keyboard's path. The
// answer that waited is discarded unsent, so that dev-menu's question stands in its pane as it stood.
test("aRowUnderItsMenuTheFiltersPanelOrTheReviewTakesNoAnsweringKey", async ({ fresh, guard, browserName }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a keyboard, and the filter as the list's own panel");
  test.setTimeout(STILLNESS_TEST_MS);
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  const { page } = await pairIn(fresh, uniqueName("under"));
  const seen = watch(fresh);
  openForm("dev-menu");
  const typed = typedIn("dev-prose");
  const asked = "ask:" + declare("dev-prose", ["--ask", "Keep the fixture keys from a covered row?", ...KEEP_OR_NOT, "--blocking"]);
  scan();
  await openStream(page);
  const poll = rowOf(page, asked), control = poll.getByTestId("row-open"), more = poll.getByTestId("row-more"), rowMenu = poll.getByTestId("row-menu");
  const review = page.getByTestId("review-row"), sheet = page.getByTestId("review-sheet"), panel = page.getByTestId("filter-sheet"), item = page.getByTestId("item");
  await expect(poll).toBeVisible({ timeout: ROW_WAIT_MS });

  // dev-menu's answer, given long ago and offline: with hera in reach again it waits under the review.
  const menuId = await openItem(page, "dev-menu");
  await answeredLongAgo(page, "1");
  await backToTheStream(page);
  await goOnline(page);
  await expect(review).toHaveText("Not sent (1) \u00B7 Review");

  // The declared poll's row is made the selected one, with the focus in it: J walks to it from wherever the
  // selection stands, and K where it stands above, since the newest question is the list's first row now (J82).
  const selected = page.locator('[data-testid="row"][data-selected="true"]');
  const rows = await page.getByTestId("row").count();
  for (const key of ["j", "k"]) {
    for (let presses = 0; presses < rows; presses += 1) {
      if ((await selected.count()) === 1 && (await selected.getAttribute("data-item")) === asked) break;
      await page.keyboard.press(key);
    }
  }
  await expect(poll).toHaveAttribute("data-selected", "true");
  await expect(control).toBeFocused();
  // A digit, Y and E, pressed under `what`: nothing is written to any item, none is opened, and the row is the selected one still.
  const nothingUnder = async (what: string): Promise<void> => {
    for (const key of WRITING_KEYS) await page.keyboard.press(key);
    await page.waitForTimeout(NOTHING_SENT_MS);
    expect(itemWrites(seen), "a digit, Y and E under " + what + " wrote nothing").toEqual([]);
    await expect(item, "and opened no item, under " + what).toHaveCount(0);
    await expect(poll, "the row selected under " + what).toHaveAttribute("data-selected", "true");
  };

  // The review of the answers not sent.
  await review.click();
  await expect(sheet).toBeVisible();
  await expect(sheet.getByTestId("review-entry")).toHaveCount(1);
  await nothingUnder("the review");
  await expect(sheet.getByTestId("review-entry"), "the answer that waits was neither sent nor discarded").toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);

  // The filter's panel, a panel of the list's own at this width: with the focus where the panel put it, and with the focus on the selected row.
  await page.getByTestId("filter-open").click();
  await expect(panel).toBeVisible();
  await expect(page.locator("dialog[open]"), "from 700 the filter is a panel, and no modal sheet").toHaveCount(0);
  await expect(page.getByTestId("filter-kind").first(), "the panel takes the focus as it opens").toBeFocused();
  await nothingUnder("the filter's panel, the focus in it");
  await control.focus();
  await expect(control).toBeFocused();
  await nothingUnder("the filter's panel, the focus on the selected row");
  await expect(panel, "no key shut the panel").toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);

  // The row's own menu, whose item with the focus stands inside the selected row.
  await poll.hover();
  await more.click();
  await expect(rowMenu).toBeVisible();
  await expect(poll.locator('[data-testid="menu-item"][data-focus="true"]')).toBeFocused();
  await nothingUnder("the row's menu");
  await expect(rowMenu, "no key pressed anything in the menu").toBeVisible();
  await page.keyboard.press("Escape");
  await expect(rowMenu).toHaveCount(0);
  await expect(more, "the menu's opener has the focus again, inside the selected row").toBeFocused();

  // Nothing stands over the list now: the digit answers the selected row, once, by the keyboard's path, and its session takes the answer.
  await page.keyboard.press("1");
  await expect.poll(() => itemWrites(seen)).toEqual([write(asked, "answer")]);
  expect(seen.bodies("POST", write(asked, "answer"))).toEqual([expect.objectContaining({ choice: "A", path: "keyboard" })]);
  await typedOnce("dev-prose", typed, KEPT);

  // dev-menu's answer is discarded under the review, and was never sent: its question stands in its pane as it stood.
  await review.click();
  await sheet.getByTestId("review-discard").click();
  await expect(sheet).toHaveCount(0);
  await expect(review).toHaveCount(0);
  await expect.poll(() => outbox(page), "the outbox once the answer is discarded").toEqual([]);
  expect(seen.bodies("POST", write(menuId, "answer")), "the answer that waited was never sent").toEqual([]);
  expect(itemWrites(seen), "one key, one write").toHaveLength(1);
  expect(paneText("dev-menu")).toContain(MENU_OPEN);
  takeCutLines(guard);
  await takeSelectReports(guard, browserName, 1);
});

// How many hosts are out of reach at once in the case below, as on the day John saw them.
const HOSTS_LOST = 9;

// John, 2026-12-03, with nine hosts lost at once: "why is there a weird "... ... ... ..." at the top of the Inbox pane?"
// Each unreachable host had a segment of its own in the freshness line, and nine of them on one line were each cut to
// their ellipsis. Two or more are one segment now, `9 hosts unreachable` (5b163848; `hostsUnreachable` of
// src/core/lines.ts), and Health names each. A sync whose health names nine hosts out of reach beside hera's own: the
// line says them in that one segment, names none of them, is one line as tall as it was, and that segment is whole, at
// a phone's width and at a desktop's. Where the line is too short for both, the connection's segment gives way and no
// other (bf661ed2: the line is 116 px shorter than its pane, for the room kept free for `Update ready`, and both
// segments were cut alike when this case was written). The stream's opening is held meanwhile, since a stream that is heard gives
// the page hera's own health in the sync's place: so the line begins `Offline \u00B7 last synced` and the time, which
// is longer than the `Live` he read it under. hera's own sync and stream again, and the segment is gone.
test("nineHostsOutOfReachAreOneWholeSegmentOfTheFreshnessLine", async ({ page }) => {
  await openStream(page);
  const line = page.getByTestId("freshness");
  await live(page);
  // The line's segments by their words; those cut at their end; on how many lines they stand; and how tall the line is.
  const read = (): Promise<{ texts: string[]; cut: string[]; lines: number; height: number }> => line.evaluate((fresh) => {
    const segments = [...fresh.querySelectorAll(".freshness-seg")];
    return {
      texts: segments.map((one) => one.textContent ?? ""), cut: segments.filter((one) => one.scrollWidth > one.clientWidth).map((one) => one.textContent ?? ""),
      lines: new Set(segments.map((one) => Math.round(one.getBoundingClientRect().top))).size, height: fresh.getBoundingClientRect().height,
    };
  });
  const before = await read();
  expect([before.cut, before.lines], "the line as hera gives it: whole, on one line").toEqual([[], 1]);
  const end = await alter(page, SYNCS, (answer) => {
    const sync = objectOf(answer), health = objectOf(sync["health"]);
    const lost = Array.from({ length: HOSTS_LOST }, (_, place) => ({ host: "dev-lost-" + String(place + 1), reachable: false, since: sync["server_time"], open_items: 0, blocking_items: 0 }));
    return { ...sync, health: { ...health, hosts: [...(Array.isArray(health["hosts"]) ? health["hosts"] as unknown[] : []), ...lost] } };
  });
  const held = (): undefined => undefined;
  await page.route(STREAMS, held);
  try {
    // The page, hidden and shown, syncs anew, and its stream's opening waits unanswered.
    await setVisibility(page, "hidden");
    await setVisibility(page, "visible");
    await expect(line).toContainText(L.hostsUnreachable(HOSTS_LOST), { timeout: LIVE_WAIT_MS });
    await expect(line).toHaveText(/^Offline \u00B7 last synced \d\d:\d\d \u00B7 9 hosts unreachable$/);
    const lost = await read();
    expect(lost.texts.filter((text) => /unreachable|dev-lost/.test(text)), "the hosts out of reach, in one segment that names none").toEqual([" \u00B7 " + String(HOSTS_LOST) + " hosts unreachable"]);
    expect(lost.cut.filter((text) => text !== lost.texts[0]), "the segments cut to an ellipsis but the connection's, which gives way first, of " + JSON.stringify(lost.texts)).toEqual([]);
    expect([lost.lines, lost.height], "the line is one line, as tall as it was").toEqual([1, before.height]);
  } finally {
    await end();
    await page.unroute(STREAMS, held);
    await setVisibility(page, "hidden");
    await setVisibility(page, "visible");
  }
  await live(page);
  await expect(line).not.toContainText("hosts unreachable", { timeout: LIVE_WAIT_MS });
});

// Nothing above the list's scroller changes height while rows can be pressed (the ruling Q28). The list's heading
// carries hera's counts, and the freshness line a segment for each thing amiss: each wrapped where its words were
// longer than the list is wide, and every row stood lower by a line. Each keeps to one line now, cut at its end, its
// whole text still in the page. The longest wording the fleet can be made to give, by a sync whose health says the
// scanner silent and the notifications down and a host of a long name out of reach, with two notices of that host's
// joined, the stream's opening held so that the line reads Offline besides; and the shortest, Live. The heading
// counts the list's rows (J126), so it names a host out of reach only for the rows it holds of it: until then a
// sync's counts alone named four here, with no row of any. And the notice line is in the page while it is empty,
// with no height; and a failed pairing's line, which stands over the list, takes no room from it. The page keeps
// the notices it was given, so the case pairs a profile of its own.
test("theListsHeadingAndItsFreshnessLineKeepToOneLineAndMoveNoRow", async ({ fresh, guard, browserName }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: the list at its narrowest");
  openForm("dev-menu");
  const { page } = await pairIn(fresh, uniqueName("head"));
  await openStream(page);
  const rows = page.getByTestId("row"), line = page.getByTestId("freshness"), title = page.getByTestId("stream-title");
  await expect(question(page, "dev-menu")).toBeVisible({ timeout: ROW_WAIT_MS });
  // hera has said the fleet's questions, the steward's among them: the page holds it, and the Inbox lists no row of it (J125 and J131, John's
  // word of 2026-12-03: "Just omit all conductor and steward messages altogether"). Until then this case waited for its row.
  await expect.poll(async () => (await dump(page)).includes(STEWARD_QUESTION), { message: "the steward's question, in the page's store", timeout: ROW_WAIT_MS }).toBe(true);
  await expect(question(page, "dev-steward"), "no row of the steward's question").toHaveCount(0);
  // The list is filtered to its polls: none of them is a Positron item's, whose row changes its height as its text
  // goes with a hidden page and comes back.
  await page.getByTestId("filter-open").click();
  await page.locator('[data-testid="filter-kind"][data-kind="poll"]').check();
  await page.getByTestId("filter-done").click();
  await expect(page.getByTestId("filter-sheet")).toHaveCount(0);
  await expect(rows.first()).toBeVisible();
  // Empty, the notice line is in the page still, a status that nothing hides from a reader's software, with no height.
  const notice = page.getByRole("status").and(page.getByTestId("foot-band").getByTestId("stream-line"));
  await expect(notice).toHaveCount(1);
  expect(await notice.boundingBox(), "the empty notice's box").toEqual(expect.objectContaining({ height: 0 }));
  // How tall the heading and the line are drawn; whether the heading is cut at its end, which is its rest's to
  // say, the part after its name that gives way; and whether a segment of the line is.
  const drawn = (): Promise<{ title: number; line: number; titleCut: boolean; lineCut: boolean }> => page.evaluate(() => {
    const heading = document.querySelector('[data-testid="stream-title"]'), fresh = document.querySelector('[data-testid="freshness"]');
    if (heading === null || fresh === null) throw new Error("the list's head is not drawn");
    const cut = (one: Element): boolean => one.scrollWidth > one.clientWidth;
    return {
      title: heading.getBoundingClientRect().height, line: fresh.getBoundingClientRect().height,
      titleCut: [...heading.querySelectorAll(".root-title-rest")].some(cut), lineCut: [...fresh.querySelectorAll(".freshness-seg")].some(cut),
    };
  });
  await live(page);
  const stood = await watchWhatStands(page);
  const short = await drawn();
  expect([short.titleCut, short.lineCut], "the heading and the line at their shortest are whole").toEqual([false, false]);

  // The longest: the page, hidden and shown, syncs anew, and its stream's opening waits unanswered.
  // Two notices of the host out of reach, each the wire sample of a notice with an id, a tag and a digest of its own (support/page.ts, longStream):
  // under the filter their host's group is no row of the list, and the heading counts them.
  const read: unknown = JSON.parse(fixture("history-read"));
  const sample = objectOf(read);
  const away = await Promise.all([1, 2].map(async (n) => {
    const number = n.toString(16);
    const item = {
      ...sample, id: "page:" + number.padStart(32, "e"), tag: number.padStart(16, "e"), native: { ...objectOf(sample["native"]), dedupe_key: number.padStart(64, "e") }, state: "open", stream: "rest", reason: null,
      asker: { ...objectOf(sample["asker"]), host: HOST_DOWN, conductor: null, steward: null },
    };
    return { ...item, display_digest: await digestOf({ item }) };
  }));
  const end = await alter(page, SYNCS, (answer) => {
    const sync = objectOf(answer), health = objectOf(sync["health"]), counts = objectOf(sync["counts"]);
    const scanner = objectOf(health["scanner"]), next = Number(sync["next"]);
    const events = [
      ...(Array.isArray(sync["events"]) ? sync["events"] as unknown[] : []),
      ...away.map((item, place) => ({ seq: next + 1 + place, at: sync["server_time"], type: "item", data: { ...item, seq: next + 1 + place, context: null } })),
    ];
    const more = (name: string): Record<string, number> => (typeof counts[name] === "number" ? { [name]: counts[name] + away.length } : {});
    return {
      ...sync, events, counts: { ...counts, ...more("unread"), ...more("rest"), ...more("notices"), unreachable: { ...objectOf(counts["unreachable"]), [HOST_DOWN]: away.length } },
      health: {
        ...health, scanner: { ...scanner, silent_s: SILENT_S }, notifier: { state: "down", since: sync["server_time"], sent_today: 0, limit: 0, mode: "normal" },
        hosts: [...(Array.isArray(health["hosts"]) ? health["hosts"] as unknown[] : []), { host: HOST_DOWN, reachable: false, since: sync["server_time"], open_items: away.length, blocking_items: 0 }],
      },
    };
  });
  const held = (): undefined => undefined;
  await page.route(STREAMS, held);
  await setVisibility(page, "hidden");
  await setVisibility(page, "visible");
  await expect(line).toContainText("Scanner silent " + String(SILENT_S / 60) + " min", { timeout: LIVE_WAIT_MS });
  // The whole of each text is in the page, for a reader's software, though the screen cuts it.
  await expect(line).toHaveText(new RegExp("^Offline.* \u00B7 Scanner silent 12 min: the stream may be incomplete \u00B7 " + HOST_DOWN + " unreachable (now|since \\d\\d:\\d\\d) \u00B7 Notifications down since \\d\\d:\\d\\d$"));
  await expect(title).toHaveText(new RegExp("^Inbox \\d+ \u00B7 2 on " + HOST_DOWN + "$"));
  const long = await drawn();

  // And the shortest again: hera's own sync and stream.
  await end();
  await page.unroute(STREAMS, held);
  await setVisibility(page, "hidden");
  await setVisibility(page, "visible");
  await live(page);
  await expect(line).not.toContainText("Scanner silent");
  await expect(title).not.toContainText(HOST_DOWN);
  const states = await stood.all(), [first] = states;
  if (first === undefined) throw new Error("the list was not read");
  const said = "of " + JSON.stringify({ short, long, states });
  // No row, and no control of the list's own, stood anywhere else at any state, each read after a change of the
  // document: under the longest words, the shortest, or the cover between them. A page shown again after it was
  // hidden draws its list anew (J91), and until hera is heard, or the list's wait for it has had its time, it draws
  // no row at all: such a state holds none to have moved, and every state that holds rows holds the same ones,
  // each where it stood.
  expect(first.made, "the list holds its rows, " + said).not.toBe("");
  const withRows = states.filter((state) => state.made !== "");
  expect(withRows.filter((state) => state.made !== first.made).map((state) => state.made), "the list was made up of the same rows throughout, " + said).toEqual([]);
  withRows.forEach((state, turn) => expect(moved(first.rows, state.rows), said + ": the rows at state " + String(turn)).toEqual([]));
  states.forEach((state, turn) => expect(state.rows["tools"], said + ": the Filter's button at state " + String(turn)).toBe(first.rows["tools"]));
  // The longest words were longer than the list is wide, and were cut; and the heading and the line are as tall under them as under the shortest.
  expect(long.titleCut, "the heading's longest words are cut at their end, " + said).toBe(true);
  expect(long.lineCut, "the line's longest words are cut at their end, " + said).toBe(true);
  expect([long.title, long.line], "the heading's height and the line's under the longest words, " + said).toEqual([short.title, short.line]);

  // A failed pairing's line stands over the list, and takes no room from it: a link that is no pairing link, opened
  // in this paired page, and then the Inbox.
  await paced(page);
  await page.goto("/pair#nonsense");
  await expect(page.getByTestId("pair-failed")).toHaveText("Not a pairing link.", { timeout: LIVE_WAIT_MS });
  await page.getByTestId("nav-stream").click();
  await expect(rows.first()).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(page.getByTestId("list").getByTestId("pair-failed")).toBeVisible();
  // The list is the whole stream now, its filter gone with the load: the Filter's button, which stands over every row, is where it stood.
  const failed = (await (await watchWhatStands(page)).all()).at(-1);
  expect(failed?.rows["tools"], "the Filter's button under a failed pairing's line").toBe(first.rows["tools"]);
  await takeSelectReports(guard, browserName, 1);
});

// hera's line for a host it cannot reach (C11), with its code, as a staged refusal carries them.
const UNREACHABLE = { status: 503, code: "host_unreachable", reason: "hera unreachable: answer when it is back." };
// The writes that a declared, routine poll's row offers by its own buttons, in their order: its two answers, Mark read, Chat and Flag.
const POLLS_WRITES: readonly string[] = ["answer:A", "answer:B", "read", "chat", "flag"];

// Each of a row's own buttons as it is drawn now, in order: what `data-action` says of it, whether it is disabled, and what `aria-busy` says, null for no word.
function ownButtons(row: Locator): Promise<[string | null, boolean, string | null][]> {
  return row.getByTestId("row-action").evaluateAll((all) => all.map((one): [string | null, boolean, string | null] =>
    [one.getAttribute("data-action"), one instanceof HTMLButtonElement && one.disabled, one.getAttribute("aria-busy")]));
}

// Case 21 of the reviews' list (the screens' review, U4; `waits` and `#during` of src/core/stream/rowWrites.ts): a
// row's controls that start a write wait from the press until that write has hera's answer, and a row starts no
// second write meanwhile. A declared, routine poll's row offers its two answers, Mark read, Chat and Flag. Chat types
// nothing and marks nothing, so its row stays where it stands while hera is asked: with the call held back on its
// way to hera, each of the row's five buttons that start a write is disabled and says that it is busy, its More is
// not, and a press where the first answer stands sends nothing; once the call has landed the chat is pushed and the
// five are the row's own again. An answer needs no such wait to be seen: its row leaves the list at the press, so
// nothing of it is left to press, and the strip reads the answer with its Undo while the call is still held back,
// and gains the bar of its hold only once hera's 202 has landed. The poll's session then takes its one answer.
test("aDelayedAnswerKeepsTheRowsButtonsBusyUntilItLands", async ({ page, profile }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a row's own buttons, under a pointer that hovers");
  test.setTimeout(STILLNESS_TEST_MS);
  const typed = typedIn("dev-prose");
  const asked = "ask:" + declare("dev-prose", ["--ask", "Keep the fixture row waiting for hera?", ...KEEP_OR_NOT, "--blocking"]);
  scan();
  const seen = watch(profile.context);
  await openStream(page, HOLD_S);
  const row = rowOf(page, asked), strip = page.getByTestId("strip"), line = page.getByTestId("strip-line"), chat = page.getByTestId("chat");
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  // hera says a question just declared at one revision and then at the next, seconds later, and a row drawn anew
  // for other words waits: so the row is left until hera has said both (SECOND_WORD_MS).
  await page.waitForTimeout(SECOND_WORD_MS);
  const busy = POLLS_WRITES.map((action) => [action, true, "true"]), free = POLLS_WRITES.map((action) => [action, false, null]);
  await expect.poll(() => ownButtons(row), "the row's own buttons, the row having stood for its settle time").toEqual(free);
  const answers = (): number[] => seen.responses("POST", write(asked, "answer")).map((answer) => answer.status);
  const chats = (): number[] => seen.responses("POST", write(asked, "chat")).map((answer) => answer.status);

  // Chat, its call held back: the row stands, and its controls that start a write wait for hera's answer.
  let held = await holdBack(page, "POST", write(asked, "chat"));
  try {
    await row.hover();
    await rowButton(row, "chat").click();
    await held.asked;
    await expect.poll(() => ownButtons(row), "the row's own buttons while its Chat is on its way").toEqual(busy);
    await expect(row.getByTestId("row-more")).toBeEnabled();
    // A press where its first answer stands, as a hand would make one meanwhile: nothing.
    const at = await middleOf(rowButton(row, "answer:A"));
    await page.mouse.click(at.x, at.y);
    await page.waitForTimeout(NOTHING_SENT_MS);
    expect(itemWrites(seen), "the row's one write, and no second while it is on its way").toEqual([write(asked, "chat")]);
    expect(chats(), "hera has not answered the Chat that is held back").toEqual([]);
    expect(await ownButtons(row), "the row's own buttons, still waiting").toEqual(busy);
    await expect(chat).toHaveCount(0);
  } finally {
    await held.release();
  }
  // It has landed: the chat is pushed, beside the list, and the row's controls are its own again.
  await expect.poll(chats, { message: "hera's answer once the Chat was let go", timeout: WRITE_WAIT_MS }).toEqual([200]);
  await expect(chat).toHaveAttribute("data-item", /^chat:/, { timeout: WRITE_WAIT_MS });
  await expect.poll(() => ownButtons(row), "the row's own buttons once its Chat has landed").toEqual(free);
  await backToTheStream(page);

  // An answer, its call held back: the row has left with the press, the strip reads the answer with its Undo and its
  // bar, and hera has named no hold yet.
  await waitedOut(page, LIST_SETTLE_MS);
  held = await holdBack(page, "POST", write(asked, "answer"));
  try {
    await row.hover();
    await rowButton(row, "answer:A").click();
    await held.asked;
    await expect(row).toHaveCount(0);
    await expect(line).toHaveText("Answered Keep \u00B7 dev-prose");
    await expect(page.getByTestId("strip-undo")).toBeVisible();
    await page.waitForTimeout(NOTHING_SENT_MS);
    expect(answers(), "hera has not answered the answer that is held back").toEqual([]);
    // The bar stands from the tap, whole, until hera has named the hold (d9ff733b: the strip is one box from the tap to the outcome).
    await expect(strip.locator("progress"), "the strip's bar, which stands from the tap").toHaveCount(1);
    await expect(row, "the row of an answer on its way").toHaveCount(0);
  } finally {
    await held.release();
  }
  // It has landed: the strip reads the answer still, now with the bar of its hold, and then hera's record of it.
  await expect.poll(answers, { message: "hera's answer once the answer was let go", timeout: WRITE_WAIT_MS }).toEqual([202]);
  await expect(strip.locator("progress")).toBeVisible();
  await expect(line).toHaveText("Answered Keep \u00B7 dev-prose");
  await expect(line).toHaveText("\u2713 Recorded", { timeout: RECORDED_WAIT_MS });
  expect(seen.bodies("POST", write(asked, "answer"))).toEqual([expect.objectContaining({ choice: "A", path: "screen" })]);
  expect(itemWrites(seen), "one Chat and one answer").toEqual([write(asked, "chat"), write(asked, "answer")]);
  await typedOnce("dev-prose", typed, KEPT);
});

// Case 22 of the reviews' list (`menuStands` of src/core/stream/stillness.ts, `drawn` of src/core/stream/over.ts: a
// row's menu is shut for good once its row is not drawn). dev-menu's question is answered from its row's menu,
// opened by More, and hera's refusal of that answer is staged by the test, in hera's own form: the row leaves at
// the press and is back at the refusal, which the strip says of the answer and its session, with hera's line. No menu stands on it then, its More says so,
// and nothing took the focus: a menu that had only been hidden while its row was away would stand open again on
// the row that came back, and put the focus on its first item. Nothing of the answer reached hera, and the menu
// stands in its pane.
test("aRowRefusedFromItsMenuComesBackWithNoMenuOpenAndTheFocusUnmoved", async ({ page, profile, guard }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a row's More, under a pointer that hovers");
  openForm("dev-menu");
  const seen = watch(profile.context);
  await openStream(page);
  const asked = question(page, "dev-menu");
  await expect(asked).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await asked.getAttribute("data-item")) ?? "";
  const row = rowOf(page, id), more = row.getByTestId("row-more"), rowMenu = row.getByTestId("row-menu");
  // Where the focus stands: `nowhere` while no control of the page has it, else the test id of the control that has it.
  const focus = (): Promise<string> => page.evaluate(() => {
    const active = document.activeElement;
    return active === null || active === document.body ? "nowhere" : active.getAttribute("data-testid") ?? active.tagName;
  });
  await waitedOut(page, LIST_SETTLE_MS);
  const lift = await refuse(page, "POST", write(id, "answer"), UNREACHABLE.status, UNREACHABLE.code, UNREACHABLE.reason);
  try {
    await row.hover();
    await more.click();
    await expect(rowMenu).toBeVisible();
    await expect(row.locator('[data-testid="menu-item"][data-focus="true"]')).toBeFocused();
    await rowMenu.locator('[data-testid="menu-item"][data-action="answer:1"]').click();
    // The answer went, by the screen's path, and was refused; the strip reads hera's line, and the row is back.
    await expect.poll(() => seen.responses("POST", write(id, "answer")).map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([UNREACHABLE.status]);
    expect(seen.bodies("POST", write(id, "answer"))).toEqual([expect.objectContaining({ choice: "1", path: "screen" })]);
    await expect(page.getByTestId("strip-line")).toHaveText("Not sent \u00B7 " + STRICT + " \u00B7 dev-menu \u00B7 " + UNREACHABLE.reason);
    await expect(row).toBeVisible();
    // A hand's time, in which a menu that came back with its row would have opened and taken the focus.
    await page.waitForTimeout(HAND_MS);
    await expect(page.getByTestId("row-menu"), "no row's menu is open").toHaveCount(0);
    await expect(more).toHaveAttribute("aria-expanded", "false");
    expect(await focus(), "where the focus stands once the refused row is back").toBe("nowhere");
  } finally {
    await lift();
  }
  expect(itemWrites(seen), "one press, one write").toEqual([write(id, "answer")]);
  expect(paneText("dev-menu"), "nothing of the refused answer reached the pane, whose menu stands").toContain(MENU_OPEN);
  // The refusal is the test's own doing.
  await expect.poll(() => guard.console, "the browser's line for the staged refusal").toContain(UNAVAILABLE_LINE);
  expect(takeLines(guard, UNAVAILABLE_LINE)).toBe(1);
});

// Where each row of the list stands in the window, by its item's id: its top, in whole CSS pixels. With `ids`,
// those rows alone.
function rowTops(page: Page, ids?: readonly string[]): Promise<Record<string, number>> {
  return page.evaluate((only) => {
    const tops: Record<string, number> = {};
    for (const row of document.querySelectorAll('[data-testid="row"][data-item]')) {
      const id = row.getAttribute("data-item") ?? "";
      if (only === null || only.includes(id)) tops[id] = Math.round(row.getBoundingClientRect().top);
    }
    return tops;
  }, ids === undefined ? null : [...ids]);
}

// Case 23 of the reviews' list, its two halves (S5.7; src/core/stream/pointers.ts), as J91 leaves them: a lift
// that the page never hears must leave the list holding nothing, and since J91 the list holds no arrival at all.
// The browser's own menu, asked for on the list, swallows a mouse's lift: the secondary button comes down on a
// section's heading, the engine asks for its menu at that press, and the button is not let go until the test's
// end, so that the page hears no lift of it. dev-menu's question, asked then, is drawn at the list's end, under
// NEW, and no row that stood has moved.
test("theContextMenuOnARunsHeaderHoldsNoArrival", async ({ page }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a mouse, whose lift the browser's own menu swallows");
  // With dev-menu's question answered, the stream holds no card of it.
  await answerMenuInThePane();
  await openStream(page);
  const menu = question(page, "dev-menu"), list = page.getByTestId("stream");
  await expect(menu).toHaveCount(0, { timeout: ROW_WAIT_MS });
  // How often the browser's own menu was asked for on the page, and how many lifts of a pointer the page has heard, from here on.
  await page.evaluate(() => {
    const heard = { menus: 0, lifts: 0 };
    Reflect.set(window, "e2eMenuAsked", heard);
    document.addEventListener("contextmenu", () => { heard.menus += 1; }, true);
    window.addEventListener("pointerup", () => { heard.lifts += 1; }, true);
  });
  const heard = (): Promise<unknown> => page.evaluate((): unknown => Reflect.get(window, "e2eMenuAsked"));
  const stood = await rowTops(page);
  const at = await middleOf(page.locator('[data-testid^="section-"]').first());
  await page.mouse.move(at.x, at.y);
  await page.mouse.down({ button: "right" });
  try {
    await expect.poll(heard, "the engine asks for its menu at the press, and the page hears no lift").toEqual({ menus: 1, lifts: 0 });
    await expect(list, "the list holds nothing once the browser's menu was asked for").not.toHaveAttribute("data-holding", "true");
    openForm("dev-menu");
    await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
    expect(await sectionOf(menu), "the section the arrival stands in").toBe("new");
    expect(await rowTops(page, Object.keys(stood)), "the rows that stood, where they stood").toEqual(stood);
    expect(await heard(), "the button is down still, its lift unheard, as the arrival is drawn").toEqual({ menus: 1, lifts: 0 });
  } finally {
    await page.mouse.up({ button: "right" });
  }
});

// And a window that loses the focus while a pointer is down on the list: what is lifted from then on is lifted
// elsewhere, and the page is told nothing of it. The mouse comes down on a section's heading and stays down; the
// window is told that it lost the focus; dev-menu's question, asked then, is drawn at the list's end, under NEW,
// the button still down, and no row that stood has moved.
test("aBlurWithAPointerDownHoldsNoArrival", async ({ page }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a mouse that is down as its window loses the focus");
  // With dev-menu's question answered, the stream holds no card of it.
  await answerMenuInThePane();
  await openStream(page);
  const menu = question(page, "dev-menu"), list = page.getByTestId("stream");
  await expect(menu).toHaveCount(0, { timeout: ROW_WAIT_MS });
  const stood = await rowTops(page);
  const lift = await holdPointer(page, page.locator('[data-testid^="section-"]').first(), false);
  try {
    await page.evaluate(() => { window.dispatchEvent(new Event("blur")); });
    await expect(list, "the list holds nothing, its window's focus lost or kept").not.toHaveAttribute("data-holding", "true");
    openForm("dev-menu");
    await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
    expect(await sectionOf(menu), "the section the arrival stands in").toBe("new");
    expect(await rowTops(page, Object.keys(stood)), "the rows that stood, where they stood").toEqual(stood);
  } finally {
    await lift();
  }
});

// A window in which the list and the detail stand side by side with no sidebar: from 700 CSS pixels, and under 1,100.
const TWO_COLUMNS_PX = 800;
// Every sheet of the app is a modal dialog, and this is every one that is open.
const OPEN_DIALOGS = "dialog[open]";

// Open pane, chosen from the menu of `row` under a pointer that hovers.
async function openPaneFromTheMenuOf(row: Locator): Promise<void> {
  await row.hover();
  await row.getByTestId("row-more").click();
  await row.getByTestId("row-menu").locator('[data-testid="menu-item"][data-action="pane"]').click();
}

// Case 29 of the reviews' list (`pushStep` and `passStep` of src/core/app/routes.ts; John's J56, by which the
// history's entry follows the pass), at 1,440 and at 800 wide, where the list stands beside the item. dev-menu's
// question is opened from its row, and J moves the pass on to another poll: the entry follows, so the path is that
// poll's, and dev-menu's row is the row of an item behind the pass. A click on it shows dev-menu's question again,
// in a new entry of its own, on a new pass. Open pane from that row's menu, while its item shows, pushes the
// session's pane over the item, an entry at the same path whose state names the pane. And a click on the row
// while its pane is in front returns to the item (the other half of the W2 review's N1): the row's open is the
// way back there, as a panel's title over its own item is, so the pane's entry is left by one Back of the page's
// own and the history is no longer for it. That row was dead until this case found it: its open wrote nothing at
// the path already shown, and the pane stayed in front (`listStep` of src/core/app/routes.ts, written with this
// case). From the item, the browser's Back then returns to the item the pass had come to. The other poll is one
// joined to the page's syncs: until J125 (John's word of 2026-12-03) it was the steward's question, which is no
// row of the Inbox now, and dev-menu's was then the list's one poll, at which J ended the pass.
test("aRowOfAnItemBehindThePassShowsItAndItsMenuOpensThePane", async ({ fresh, guard, browserName }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: the list beside the item, a keyboard and a pointer that hovers");
  test.setTimeout(STILLNESS_TEST_MS);
  await answerDialogInThePane();
  openForm("dev-menu");
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("behind"));
  const size = page.viewportSize();
  if (size === null) throw new Error("the project gives its pages no window");
  const end = await longStream(page, 0, 1);
  const item = page.getByTestId("item"), paneScreen = page.getByTestId("pane"), menu = question(page, "dev-menu");
  const entries = (): Promise<number> => page.evaluate(() => history.length);
  const state = (): Promise<unknown> => page.evaluate(() => history.state as unknown);
  const path = (): string => new URL(page.url()).pathname;
  const widths = [size.width, TWO_COLUMNS_PX];
  try {
    for (const width of widths) {
      const at = " at " + String(width);
      await page.setViewportSize({ width, height: size.height });
      await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width);
      await openStream(page);
      await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
      await onlyQuestions(page);

      // dev-menu's question, and J: the pass is on another poll, and the entry has followed it.
      const first = await open(page, menu), firstPath = path();
      await page.waitForTimeout(HAND_MS);
      await page.keyboard.press("j");
      await expect(item, "the pass has moved on" + at).not.toHaveAttribute("data-item", first);
      await expect(item, "the pass came to another item" + at).toHaveAttribute("data-item", /./);
      const second = (await item.getAttribute("data-item")) ?? "";
      await expect.poll(path, "the entry follows the pass" + at).not.toBe(firstPath);
      const behind = await entries();

      // The row of the item behind the pass: its item shows, in a new entry that names it.
      await menu.getByTestId("row-open").click({ position: ROW_START });
      await expect(item, "the row of the item behind the pass shows it" + at).toHaveAttribute("data-item", first);
      await expect(item).toHaveAttribute("data-bar", "options");
      expect([path(), await entries(), await state()], "the row is a new entry at its item's path" + at).toEqual([firstPath, behind + 1, { v: 1, item_id: first }]);

      // Open pane from that row's menu, while its item shows: the pane, in an entry at the same path.
      await openPaneFromTheMenuOf(menu);
      await expect(paneScreen).toBeVisible();
      await expect(item, "the pane stands in the item's place" + at).toHaveCount(0);
      await expect(page.getByTestId("pane-title")).toHaveText("Terminal view dev-menu");
      expect([path(), await entries(), await state()], "the pane is an entry at the same path" + at)
        .toEqual([firstPath, behind + 2, { v: 1, item_id: first, session_id: expect.stringMatching(SESSION_ID), view: "pane" }]);

      // A click on the row while its pane is in front: the way back to the item, in the item's own entry, and no entry more.
      await menu.getByTestId("row-open").click({ position: ROW_START });
      await expect(paneScreen, "the row of the item under its pane returns to the item" + at).toHaveCount(0);
      await expect(item).toHaveAttribute("data-item", first);
      await expect(item).toHaveAttribute("data-bar", "options");
      expect([path(), await entries(), await state()], "the item's own entry is in front again, and the history is no longer" + at)
        .toEqual([firstPath, behind + 2, { v: 1, item_id: first }]);
      // And the browser's Back from the row's entry returns to the item the pass had come to.
      await page.goBack();
      await expect(item, "Back returns to the item the pass had come to" + at).toHaveAttribute("data-item", second);
      await expect(paneScreen).toHaveCount(0);
    }
  } finally {
    await page.setViewportSize(size);
    await end();
  }
  expect(itemWrites(seen), "nothing was written to any item").toEqual([]);
  // The filter was drawn once at each width.
  await takeSelectReports(guard, browserName, widths.length);
});

// Case 30 of the reviews' list (`pushStep` of src/core/app/routes.ts: the very screen that is in front is no second
// entry). From 700 the list stands beside the detail, and a row's menu can be opened while that row's pane is in
// front: Open pane chosen there a second time asks for the screen that already stands. dev-menu's question is
// opened from its row, and Open pane is chosen from the row's menu twice: after the second the pane stands as it
// stood, the history is no longer than after the first, and one Back of the browser returns to the item.
test("openPaneTwiceFromARowsMenuIsOneEntry", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: the list beside the item's pane, and a pointer that hovers");
  openForm("dev-menu");
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("twice"));
  await openStream(page);
  const item = page.getByTestId("item"), paneScreen = page.getByTestId("pane"), menu = question(page, "dev-menu");
  const entries = (): Promise<number> => page.evaluate(() => history.length);
  const state = (): Promise<unknown> => page.evaluate(() => history.state as unknown);
  const first = await open(page, menu);
  const opened = await entries();

  await openPaneFromTheMenuOf(menu);
  await expect(paneScreen).toBeVisible();
  const paned = await state();
  expect([await entries(), paned], "the pane is one entry").toEqual([opened + 1, { v: 1, item_id: first, session_id: expect.stringMatching(SESSION_ID), view: "pane" }]);
  await expect(paneScreen).toHaveAttribute("data-session", String(member(paned, "session_id")));

  // A second time, from the same row's menu, while the pane is in front.
  await openPaneFromTheMenuOf(menu);
  await expect(menu.getByTestId("row-menu"), "the menu is gone").toHaveCount(0);
  await page.waitForTimeout(HAND_MS);
  await expect(paneScreen).toBeVisible();
  expect([await entries(), await state()], "Open pane a second time wrote no entry").toEqual([opened + 1, paned]);

  // One Back returns to the item.
  await page.goBack();
  await expect(paneScreen, "one Back leaves the pane").toHaveCount(0);
  await expect(item).toHaveAttribute("data-item", first);
  expect(await state()).toEqual({ v: 1, item_id: first });
  expect(itemWrites(seen), "nothing was written to any item").toEqual([]);
});

// The whole-branch review's C12 (the fix wave's Task 54; `listStep` of src/core/app/routes.ts). The row of the item
// under its own pane is the way back to that item only while the item's screen beneath the pane still has it in
// front. Where the pass moved on beneath the pane, Back would show another item, and the row's open was a push that
// wrote no entry and began a new pass under the pane, which stayed in front: the row was dead on its first press.
//
// Under a pane no key and no Undo moves the pass: the item's screen takes none of them while it is covered. The pass
// moves beneath a pane where an Undo pressed on the item's screen is answered by hera only once the pane stands,
// and that is what is staged. Since J104 and the ruling on it of 2026-12-02 the Undo that brings the pass back is
// the Undo of an answer given on the item's own screen, and of no other: the Undo of an answer from another item's
// row leaves the detail where it is. So: the list is held to two polls, dev-menu's question and one that dev-prose
// declares. dev-menu's question is opened and answered on its own screen, inside a hold, and the screen goes on to
// the declared poll. The strip's Undo is pressed: hera's answer is held back by the test, the hold dropped on hera
// meanwhile; dev-prose's pane is pushed over the poll's item from its row's menu; and the answer is let go. Beneath
// the pane the pass is on dev-menu's question now. The list says so: the row that reads as selected is the row of
// the item in front, and it is dev-menu's, while the path and the pane are the poll's still. One click on the
// poll's row then shows its question: one entry over the pane's, at the same path, which names the item and no
// pane. The pane's own entry lies under it, one Back of the browser away, and a second Back leaves the pane for the
// item beneath it. The writes are dev-menu's answer, undone inside its hold, and at the end the poll's own, from its
// row, so that it stands for no later test.
test("oneClickOnTheRowOfTheItemUnderAPaneShowsItWhereThePassMovedOnBeneath", async ({ fresh, guard, browserName }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: the list beside the item's pane, and a pointer that hovers");
  test.setTimeout(STILLNESS_TEST_MS);
  await answerDialogInThePane();
  openForm("dev-menu");
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("beneath"));
  const typed = typedIn("dev-prose");
  const asked = "ask:" + declare("dev-prose", ["--ask", "Keep the fixture pass beneath its pane?", ...KEEP_OR_NOT, "--blocking"]);
  scan();
  await openStream(page, HOLD_S);
  const item = page.getByTestId("item"), paneScreen = page.getByTestId("pane"), undo = page.getByTestId("strip-undo");
  const menu = question(page, "dev-menu"), poll = rowOf(page, asked);
  const entries = (): Promise<number> => page.evaluate(() => history.length);
  const state = (): Promise<unknown> => page.evaluate(() => history.state as unknown);
  const path = (): string => new URL(page.url()).pathname;
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(poll).toBeVisible({ timeout: ROW_WAIT_MS });
  const menuId = (await menu.getAttribute("data-item")) ?? "";
  // The list is filtered to those two: its polls, of the group the fleet's own sessions are in. The screen goes on from the one to the other.
  await page.getByTestId("filter-open").click();
  await page.locator('[data-testid="filter-kind"][data-kind="poll"]').check();
  await page.getByTestId("filter-group").selectOption({ label: "dev-fleet" });
  await page.getByTestId("filter-done").click();
  await expect(page.getByTestId("row")).toHaveCount(2, { timeout: ROW_WAIT_MS });

  // hera's answer to the Undo, its `DELETE` of the hold, which reaches hera at once and is kept from the page until the test lets it go.
  let letGo: () => void = () => undefined, taken: () => void = () => undefined;
  const heldBack = new Promise<void>((resolve) => { letGo = resolve; }), dropped = new Promise<void>((resolve) => { taken = resolve; });
  const holds = (url: URL): boolean => url.pathname.startsWith("/v1/holds/");
  const late = async (route: Route): Promise<void> => {
    if (route.request().method() !== "DELETE") {
      await route.fallback();
      return;
    }
    const response = await route.fetch();
    taken();
    await heldBack;
    await route.fulfill({ response });
  };
  await page.route(holds, late);
  try {
    // dev-menu's question, answered on its own screen: hera holds the answer, and the screen has gone on to the declared poll, whose entry the path follows.
    await open(page, menu);
    const menuPath = path();
    await option(page, "2").click();
    await expect(page.getByTestId("strip-line")).toHaveText("Answered Permissive \u00B7 dev-menu");
    await expect.poll(() => seen.responses("POST", "/answer").map((one) => one.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    await expect(item, "the screen went on to the other poll").toHaveAttribute("data-item", asked);
    await expect.poll(path, "the entry follows the pass").not.toBe(menuPath);
    const under = asked, itemPath = path();

    // Undo, the item's screen's: hera drops the hold, and its answer does not reach the page yet.
    await undo.click();
    await dropped;

    // dev-prose's pane over the poll's item, meanwhile: an entry at the same path, whose state names the pane.
    await openPaneFromTheMenuOf(poll);
    await expect(paneScreen).toBeVisible();
    await expect(page.getByTestId("pane-title")).toHaveText("Terminal view dev-prose");
    const paned = await state(), stacked = await entries();
    expect([path(), paned]).toEqual([itemPath, { v: 1, item_id: under, session_id: expect.stringMatching(SESSION_ID), view: "pane" }]);

    // hera's answer comes: beneath the pane the pass goes back to dev-menu's question, which the list marks as the item in front. The pane stands, and the path and
    // the entry are as they were.
    letGo();
    await expect(undo).toHaveCount(0, { timeout: WRITE_WAIT_MS });
    await expect(menu).toBeVisible({ timeout: WRITE_WAIT_MS });
    await expect(menu, "beneath the pane the pass is on the item of the write").toHaveAttribute("data-selected", "true", { timeout: WRITE_WAIT_MS });
    await expect(poll).not.toHaveAttribute("data-selected", "true");
    await expect(paneScreen).toBeVisible();
    expect([path(), await entries(), await state()], "the pane's entry is in front still").toEqual([itemPath, stacked, paned]);

    // One click on the row of the item under the pane: its item shows, in one entry over the pane's.
    await poll.getByTestId("row-open").click({ position: ROW_START });
    await expect(paneScreen, "the first press on the row of the item under the pane shows the item").toHaveCount(0);
    await expect(item).toHaveAttribute("data-item", under);
    await expect(item).toHaveAttribute("data-bar", "options");
    await expect(poll).toHaveAttribute("data-selected", "true");
    expect([path(), await entries(), await state()], "one entry over the pane's, at the same path, which names the item and no pane")
      .toEqual([itemPath, stacked + 1, { v: 1, item_id: under }]);

    // The pane's own entry lies under the new one, one Back of the browser away; and a second Back leaves the pane for the item beneath it.
    await page.goBack();
    await expect(paneScreen, "one Back returns to the pane's entry").toBeVisible();
    expect([path(), await state()]).toEqual([itemPath, paned]);
    await page.goBack();
    await expect(paneScreen, "a second Back leaves the pane").toHaveCount(0);
    await expect(item).toHaveAttribute("data-item", under);
    expect(await state()).toEqual({ v: 1, item_id: under });
  } finally {
    letGo();
    await page.unroute(holds, late);
  }
  expect(itemWrites(seen), "the one answer, undone inside its hold, and nothing else").toEqual([write(menuId, "answer")]);
  expect(seen.bodies("POST", "/answer")).toHaveLength(1);
  // The declared poll is answered from its row, so that it stands for no later test: dev-prose takes the one answer.
  await waitedOut(page, LIST_SETTLE_MS);
  await poll.hover();
  await rowButton(poll, "answer:A").click();
  await typedOnce("dev-prose", typed, KEPT);
  await takeSelectReports(guard, browserName, 1);
});

// The name, on a page's `window`, of what the watcher of the title keeps.
const TITLES = "e2eTitlesBesideAPositronItem";
// A Positron item's title in the tab: the fixed words, after the count where there is one (J224).
const POSITRON_TITLE = /^(?:\(\d+\) )?Positron item$/;
// The most presses of the down chevron by which a pass comes to an item of the fixture's stream.
const MOST_SKIPS = 40;

// In the page, from now on, at every change of the document, the title's among them: while the item's screen is
// marked as a Positron item's, the title is read. `beside` counts those readings, and `others` keeps each title
// read there that was not `Positron item` after the count or after none (J224 puts the count first, there too). A change is told once the script that made it has run to its end, before
// the browser paints: what is read is the page as one turn of its drawing left it.
async function watchTheTitleBesideAPositronItem(page: Page): Promise<() => Promise<{ beside: number; others: string[] }>> {
  await page.evaluate((name) => {
    const kept: { beside: number; others: string[] } = { beside: 0, others: [] };
    Reflect.set(window, name, kept);
    new MutationObserver(() => {
      if (document.querySelector('[data-testid="item"]')?.getAttribute("data-positron") !== "true") return;
      kept.beside += 1;
      if (!/^(?:\(\d+\) )?Positron item$/.test(document.title)) kept.others.push(document.title);
    }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  }, TITLES);
  return async () => {
    const kept: unknown = JSON.parse(await page.evaluate((name) => JSON.stringify(Reflect.get(window, name) ?? null), TITLES));
    const beside = member(kept, "beside"), others = member(kept, "others");
    return { beside: typeof beside === "number" ? beside : 0, others: Array.isArray(others) ? others.map(String) : [] };
  };
}

// The fix wave's Task 54, the second half of the whole-branch review's C11 (P9; C11.7's title rule): the title is
// `Positron item`, and never the Inbox's, as the pass moves to a Positron item. (Until J224, 2026-12-14, the rule read
// "no count shows": the Inbox's title alone carried one. The count stands first in both titles now, so what is held
// is the title's words.) A move of the pass, by the down chevron, J, K or an answer,
// begins no new pass and draws the item's screen alone: the root knew of the item in front only once that screen
// had said so, in an effect after the browser had painted the Positron item, and wrote the title in an effect of its
// own, a paint later. For those drawings the tab read `Inbox (n)` beside a Positron item. The item's screen says
// what it shows as its drawing is committed now, the root draws again in the same turn, and that drawing writes
// the title as it is committed: at no change of the page does a Positron item's screen stand under another title.
//
// dev-positron asks a question, which hera says twice; dev-menu's question, a personal one, is opened from its row,
// and the title is the Inbox's. From there the page is watched at every change of its document, and the down
// chevron is pressed until the pass has come to dev-positron's question: the pass begins at the top of the stream
// at each press, so the item before the Positron one is whichever the stream holds there, and none of them is
// written to. The watcher has then read the title beside the Positron item's screen, and every reading was
// `Positron item`. The question is answered as it reads, so that it stands for no later test.
test("positronItemIsTheTitleAsThePassMovesToAPositronItem", async ({ fresh, guard, browserName }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a window whose tab shows the title, with the item beside its list");
  test.setTimeout(STILLNESS_TEST_MS);
  openForm("dev-menu");
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("title"));
  const id = "ask:" + declare("dev-positron", ["--ask", "Keep the fixture lane as it is?", ...KEEP_OR_NOT, "--blocking"]);
  scan();
  await openStream(page);
  const item = page.getByTestId("item"), row = rowOf(page, id);
  // hera says a question just declared at one revision and then at the next, seconds later: the row is left until it has said both.
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  await page.waitForTimeout(SECOND_WORD_MS);
  await expect(row).toBeVisible();
  // The pass walks the list under its filter, here the questions alone: since J104 it goes on from the item shown down
  // the list and round to its top, and unfiltered it would come by a chat, whose screen is its own and has no chevron.
  await onlyQuestions(page);
  await expect(row).toBeVisible();

  // dev-menu's question, a personal one, beside the list: the title is the Inbox's, with its count or without.
  await openItem(page, "dev-menu");
  await expect(item).not.toHaveAttribute("data-positron", "true");
  await expect(page).toHaveTitle(/^(?:\(\d+\) )?Inbox$/);

  // The pass is moved on, under the watcher, until it has come to dev-positron's question.
  const titles = await watchTheTitleBesideAPositronItem(page);
  for (let skips = 0; skips < MOST_SKIPS; skips += 1) {
    const shown = await item.getAttribute("data-item");
    if (shown === id) break;
    expect(shown, "the pass has not ended short of the Positron item").not.toBeNull();
    await page.getByTestId("item-next").click();
    await expect(item).not.toHaveAttribute("data-item", shown ?? "");
  }
  await expect(item).toHaveAttribute("data-item", id);
  await expect(item).toHaveAttribute("data-positron", "true");
  await expect(page).toHaveTitle(POSITRON_TITLE);
  const read = await titles();
  expect(read.beside, "the title was read beside the Positron item's screen").toBeGreaterThan(0);
  expect(read.others, "every title read beside a Positron item's screen").toEqual([]);

  // The question is answered as it reads: hera takes the answer, and the pane is typed it once.
  await expect(item).toHaveAttribute("data-bar", "options", { timeout: ROW_WAIT_MS });
  const typed = typedIn("dev-positron");
  await option(page, "A").click();
  await expect.poll(() => seen.responses("POST", write(id, "answer")).map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  await typedOnce("dev-positron", typed, KEPT);
  expect(itemWrites(seen), "the one answer, and nothing written to any item the pass came by").toEqual([write(id, "answer")]);
  await takeSelectReports(guard, browserName, 1);
});

// The fix wave's Task 54, its second fix round (P9; C11.7's title rule): the title stays `Positron item` as a
// personal item is opened over a Positron item, until the Positron item's screen is let go (the count before it since J224). The item's screen is one screen through every pass, and lets go of the item
// of the pass before only once the drawing that begins the next has been painted: a personal item's row pressed
// beside an open Positron item is drawn once with the Positron item's screen still in the detail. The root judged
// that drawing by the rows alone, that the item opened is a personal one, and wrote `Inbox (n)` as it was committed:
// the tab read the Inbox's title beside a Positron item for that frame. The title holds `Positron item` now while the item's
// screen, as it last said, shows a Positron item, and the screen says that it shows none in the very drawing that
// lets the item go.
//
// dev-positron asks a question, which hera says twice, and its item is opened from its row. From there the page is
// watched at every change of its document. dev-menu's question, a personal one, is opened from its row, the Positron
// item's from its own, and both once more: at each press on dev-menu's row the Positron item's screen stands in the
// detail for a drawing, and at each press on the Positron item's row the screen comes to show it, which the watcher
// reads. Every title it read beside the Positron item's screen was `Positron item`, and once the personal item
// shows the title is the Inbox's. The question is answered as it reads, so that it stands for no later test.
test("positronItemIsTheTitleAsAPersonalItemOpensOverAPositronItem", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a window whose tab shows the title, with the item beside its list");
  test.setTimeout(STILLNESS_TEST_MS);
  openForm("dev-menu");
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("title"));
  const id = "ask:" + declare("dev-positron", ["--ask", "Keep the fixture berth as it is?", ...KEEP_OR_NOT, "--blocking"]);
  scan();
  await openStream(page);
  const item = page.getByTestId("item"), row = rowOf(page, id), menu = question(page, "dev-menu");
  // hera says a question just declared at one revision and then at the next, seconds later: the row is left until it has said both.
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  await page.waitForTimeout(SECOND_WORD_MS);
  await expect(row).toBeVisible();
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  const menuId = (await menu.getAttribute("data-item")) ?? "";

  // The Positron item, opened from its row, beside the list: its screen is marked a Positron item's, under its title.
  const openPositron = async (): Promise<void> => {
    await row.getByTestId("row-open").click({ position: ROW_START });
    await expect(item).toHaveAttribute("data-item", id, { timeout: ROW_WAIT_MS });
    await expect(item).toHaveAttribute("data-positron", "true");
    await expect(page).toHaveTitle(POSITRON_TITLE);
  };
  await openPositron();

  // Under the watcher: dev-menu's row is pressed beside the Positron item, twice, with the Positron item opened again between.
  const titles = await watchTheTitleBesideAPositronItem(page);
  for (const round of [1, 2]) {
    await menu.getByTestId("row-open").click({ position: ROW_START });
    await expect(item, "the personal item shows, round " + String(round)).toHaveAttribute("data-item", menuId, { timeout: ROW_WAIT_MS });
    await expect(item).not.toHaveAttribute("data-positron", "true");
    await expect(page).toHaveTitle(/^(?:\(\d+\) )?Inbox$/);
    await openPositron();
  }
  const read = await titles();
  expect(read.beside, "the title was read beside the Positron item's screen").toBeGreaterThan(0);
  expect(read.others, "every title read beside a Positron item's screen").toEqual([]);

  // The question is answered as it reads: hera takes the answer, and the pane is typed it once.
  await expect(item).toHaveAttribute("data-bar", "options", { timeout: ROW_WAIT_MS });
  const typed = typedIn("dev-positron");
  await option(page, "A").click();
  await expect.poll(() => seen.responses("POST", write(id, "answer")).map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  await typedOnce("dev-positron", typed, KEPT);
  expect(itemWrites(seen), "the one answer, and nothing written to the personal item").toEqual([write(id, "answer")]);
});

// Case 33 of the reviews' list, what stands over the list (the look-and-feel addendum, 4.15; `drawn` of
// src/core/stream/over.ts, `standsAsSheet` of src/core/stream/screen.ts). A sheet is a modal dialog, which the
// browser draws above the cover of a hidden page: the drawing that covers the root draws none, and lets go of it
// for good. The review of the answers not sent is a sheet in every layout, and holds dev-menu's answer, given more
// than ten minutes ago offline; the filter is a sheet in one column, on a phone. Each in turn: the page is hidden,
// and no dialog is open under the cover; it is shown again, and none opens by itself; and the answer that waits is
// under the review still.
//
// From 700 the filter is a panel of the list's own, and a row's menu is one in every layout with a pointer that
// hovers: neither is a modal dialog, so the cover lies over each as over the rest of the page. In the desktop
// projects the case reads that: under the cover the panel is in the page still, with no dialog open, and shown
// again it stands open as John left it. So does a row's menu, since his word of 2026-12-03: the list stands through
// a page put away and shown again (src/core/stream/stable.ts), and its row's menu with it.
//
// The answer that waited is discarded unsent, so that dev-menu's question stands in its pane as it stood. An
// item's own sheets are held by the test of this name in item.spec.ts.
test("theCoverShutsEveryDialogAndNoneReopens", async ({ fresh, guard, browserName }, info) => {
  const phone = info.project.name.endsWith("-phone");
  test.setTimeout(STILLNESS_TEST_MS);
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  const { page } = await pairIn(fresh, uniqueName("covered"));
  const seen = watch(fresh);
  openForm("dev-menu");
  await openStream(page);
  const review = page.getByTestId("review-row"), sheet = page.getByTestId("review-sheet"), panel = page.getByTestId("filter-sheet");
  const dialogs = page.locator(OPEN_DIALOGS), cover = page.getByTestId("cover"), menu = question(page, "dev-menu");
  const hide = async (): Promise<void> => {
    await setVisibility(page, "hidden");
    await expect(cover).toBeVisible();
  };
  const show = async (): Promise<void> => {
    await setVisibility(page, "visible");
    await expect(cover).toBeHidden();
    await live(page);
    await page.waitForTimeout(HAND_MS);
  };

  // dev-menu's answer, given long ago and offline: with hera in reach again it waits under the review.
  const menuId = await openItem(page, "dev-menu");
  await answeredLongAgo(page, "1");
  await backToTheStream(page);
  await goOnline(page);
  await expect(review).toHaveText("Not sent (1) \u00B7 Review");

  // The review, a sheet in every layout.
  await review.click();
  await expect(sheet).toBeVisible();
  await expect(sheet.getByTestId("review-entry")).toHaveCount(1);
  await expect(dialogs, "the review is a modal dialog").toHaveCount(1);
  await hide();
  await expect(dialogs, "no dialog is open under the cover: the review").toHaveCount(0);
  await expect(sheet).toHaveCount(0);
  await show();
  await expect(dialogs, "shown again, the review does not open by itself").toHaveCount(0);
  await expect(sheet).toHaveCount(0);
  await expect(review, "the answer that waits is under the review still").toHaveText("Not sent (1) \u00B7 Review");

  await page.getByTestId("filter-open").click();
  await expect(panel).toBeVisible();
  if (phone) {
    // The filter, a sheet in one column.
    await expect(dialogs, "in one column the filter is a modal dialog").toHaveCount(1);
    await hide();
    await expect(dialogs, "no dialog is open under the cover: the filter").toHaveCount(0);
    await expect(panel).toHaveCount(0);
    await show();
    await expect(dialogs, "shown again, the filter does not open by itself").toHaveCount(0);
    await expect(panel).toHaveCount(0);
  } else {
    // The filter's panel, and a row's menu: no modal dialog, so each stays, under the cover and after it.
    await expect(dialogs, "from 700 the filter is a panel, and no modal sheet").toHaveCount(0);
    await hide();
    await expect(dialogs).toHaveCount(0);
    await expect(panel, "the filter's panel is in the page under the cover").toHaveCount(1);
    await show();
    await expect(panel, "shown again, the filter's panel stands as it stood").toBeVisible();
    await expect(dialogs).toHaveCount(0);
    await page.getByTestId("filter-done").click();
    await expect(panel).toHaveCount(0);

    // The menu of a row that stands: dev-menu's question has none while its answer waits under the review (J100),
    // so the list's first row serves.
    await expect(menu, "the question whose answer waits has no row").toHaveCount(0);
    const standing = page.getByTestId("row").first(), rowMenu = standing.getByTestId("row-menu");
    await standing.hover();
    await standing.getByTestId("row-more").click();
    await expect(rowMenu).toBeVisible();
    await expect(dialogs, "a row's menu is no modal dialog").toHaveCount(0);
    await hide();
    await expect(dialogs).toHaveCount(0);
    // The list stands through a page shown again, and the row's menu with it, open as he left it; Escape shuts it.
    await show();
    await expect(page.getByTestId("row").first()).toBeVisible({ timeout: ROW_WAIT_MS });
    await expect(rowMenu, "shown again, the row's menu stands as it stood").toBeVisible();
    await expect(dialogs).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("row-menu")).toHaveCount(0);
  }

  // dev-menu's answer is discarded under the review, and was never sent: its question stands in its pane as it stood.
  await review.click();
  await sheet.getByTestId("review-discard").click();
  await expect(sheet).toHaveCount(0);
  await expect(review).toHaveCount(0);
  await expect.poll(() => outbox(page), "the outbox once the answer is discarded").toEqual([]);
  await expect(menu, "the question is John's to answer again, and has its row").toBeVisible();
  expect(seen.bodies("POST", write(menuId, "answer")), "the answer that waited was never sent").toEqual([]);
  expect(itemWrites(seen), "nothing was written to any item").toEqual([]);
  expect(paneText("dev-menu")).toContain(MENU_OPEN);
  takeCutLines(guard);
  await takeSelectReports(guard, browserName, 1);
});

// The host of a long list that stands under a group, for how long before now it has been out of reach, and the wire
// sample its rows are made of: a notice of that host.
const DOWN_HOST = "clio";
const DOWN_FOR_MS = 3_600_000;
const DOWN_NOTICE = "clio-notice";

// As many notices of the host `clio` as `rows`, made as longStream makes its own (support/page.ts): each the wire
// sample `clio-notice` under an id, a tag and a dedupe key of its own, numbered from 1, a `since` a second after
// the one before it, and the digest that is its own by the client's own function (C5.1).
async function downHostsNotices(rows: number): Promise<Record<string, unknown>[]> {
  const read: unknown = JSON.parse(fixture(DOWN_NOTICE));
  const sample = objectOf(read), since = Date.parse(String(sample["since"]));
  return Promise.all(Array.from({ length: rows }, async (_, place) => {
    const number = (place + 1).toString(16);
    const item = {
      ...sample, id: "page:" + number.padStart(32, "0"), tag: number.padStart(16, "0"), since: new Date(since + place * 1_000).toISOString(),
      native: { ...objectOf(sample["native"]), dedupe_key: number.padStart(64, "0") },
    };
    return { ...item, display_digest: await digestOf({ item }) };
  }));
}

// Case 36 of the reviews' list (the look-and-feel addendum, section 6; `ReturnPlace` and `returnStep` of
// src/core/stream/screen.ts, `returnedTo` and `pressed` of src/core/stream/selection.ts), on a phone, where the
// item's screen stands in the list's place and the list is drawn anew at each return, every group shut. Thirty
// notices of a host that cannot be reached are joined to the page's syncs: they stand under the host's one group,
// shut at first. The stream's opening is held unanswered, since its first frames are hera's own counts and health,
// which would take the place of the sync's. The group is opened, and the thirtieth row, which stands below the
// window, is brought up and opened. The item's way back: the list is drawn anew, the group that holds the row is
// open again, and the row is in view, selected as the mark of his place. A touch on the list lets the mark go.
test("theThirtiethRowIsInViewAndSelectedAfterBack", async ({ fresh }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: one column, in which the list is drawn anew at each return");
  test.setTimeout(STILLNESS_TEST_MS);
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("thirtieth"));
  const notices = await downHostsNotices(LONG_ROWS);
  // The list's thirtieth row is the notice asked first: a section's newest stands first (J82, J94), and the group's with it.
  const thirtieth = String(notices[0]?.["id"]);
  const end = await join(page, notices, { host: DOWN_HOST, since: new Date(Date.now() - DOWN_FOR_MS).toISOString() });
  const unanswered = (): undefined => undefined;
  await page.route(STREAMS, unanswered);
  try {
    page.setDefaultTimeout(ACT_WAIT_MS);
    await paced(page);
    await page.goto("/stream");
    const group = page.locator('[data-testid="group"][data-host="' + DOWN_HOST + '"]'), row = rowOf(page, thirtieth), item = page.getByTestId("item");
    const selected = page.locator('[data-testid="row"][data-selected="true"]');

    // The host's one group, shut, with its thirty items; opened, its thirtieth row stands below the window.
    await expect(group).toHaveCount(1, { timeout: LIVE_WAIT_MS });
    await expect(group).toHaveText(new RegExp(" \\u00B7 " + String(LONG_ROWS) + " items$"));
    await expect(group).toHaveAttribute("aria-expanded", "false");
    await expect(row).toHaveCount(0);
    await group.click();
    await expect(group).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator('[data-testid="row"][data-item^="page:0000000000000000"]')).toHaveCount(LONG_ROWS);
    await expect(row, "the thirtieth row stands below the window").not.toBeInViewport();
    await expect(selected).toHaveCount(0);

    // The thirtieth row, brought up and opened: its item's screen stands in the list's place.
    await row.scrollIntoViewIfNeeded();
    await row.getByTestId("row-open").tap({ position: ROW_START });
    await expect(item).toHaveAttribute("data-item", thirtieth);
    await expect(page.getByTestId("stream")).toHaveCount(0);

    // Back: the list anew, the row's group open again, and the row in view and selected. And in every frame
    // that shows the list anew: no frame is drawn with the list at its top, its group shut or its row below the
    // window, before it stands at his row (the polish wave's audit 1, row 1; support/placed.ts).
    await watchPlace(page, { list: '[data-testid="stream"]', rows: '[data-testid="group"], li[data-item]', row: 'li[data-item="' + thirtieth + '"]' });
    await page.getByTestId("item-back").tap();
    await expect(item).toHaveCount(0);
    await expect(page.getByTestId("stream")).toBeVisible();
    await expect(group, "the group that holds the row is opened again").toHaveAttribute("aria-expanded", "true");
    await expect(row, "the row John came back from is selected").toHaveAttribute("data-selected", "true");
    await expect(row, "and in view").toBeInViewport();
    await expect(selected).toHaveCount(1);
    await page.waitForTimeout(FRAMES_MS);
    const frames = await placeFrames(page);
    expect(frames.length, "the frames that drew the list anew").toBeGreaterThan(0);
    expect(frames.filter((frame) => !frame.seen), "the frames that drew the list anew without his row in view, of " + JSON.stringify(frames.slice(0, 6))).toEqual([]);

    // A touch on the list, which opens nothing: the mark of his place is gone.
    const lift = await holdPointer(page, group, true);
    await lift();
    await expect(selected, "a touch lets the mark go").toHaveCount(0);
    await expect(group).toHaveAttribute("aria-expanded", "true");
    await expect(item).toHaveCount(0);
    expect(itemWrites(seen), "nothing was written to any item").toEqual([]);
  } finally {
    await page.unroute(STREAMS, unanswered);
    await end();
  }
});

// The row a link brought the page to (the look-and-feel addendum, section 6; `LinkArrival` of
// src/core/stream/screen.ts), beside its item, on a desktop: the page is loaded at the link of the last row of a
// long list, which stands below the window. The list's first drawing with rows stands at that row already, in the
// same frame: no frame is drawn with the list at its top first (the polish wave's audit 1, row 1). The row is
// ringed, as before. This test guards that frame and proves nothing of the change that made the arrival a layout
// effect: it held before it too, in Chromium and in WebKit, since a page that loads draws more than once before
// its first frame and a drawing's waiting effects run before the next drawing. The return to a row on a phone,
// above, and the Fleet's (fleet.spec.ts) are the ones that fail with the place taken after the paint.
test("theRowALinkBroughtThePageToIsInViewInTheListsFirstFrame", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: the list beside its item");
  test.setTimeout(STILLNESS_TEST_MS);
  const { page } = await pairIn(fresh, uniqueName("linked"));
  const end = await longStream(page, LONG_ROWS);
  try {
    // The list's last row is the notice asked first (J82, J94): the first of longStream's, by its id and its tag.
    // The page holds it from its first sync on, at the stream: hera holds none of the joined items, and would be
    // asked for one the page does not hold.
    const id = "page:" + "1".padStart(32, "0"), tag = "1".padStart(16, "0"), row = rowOf(page, id);
    await openStream(page);
    await expect(row).toHaveCount(1, { timeout: ROW_WAIT_MS });
    await expect(row, "the list's last row stands below the window").not.toBeInViewport();
    await watchPlaceFromLoad(page, { list: '[data-testid="stream"]', rows: "li[data-item]", row: 'li[data-item="' + id + '"]' });
    await paced(page);
    await page.goto("/item/" + tag);
    await expect(page.getByTestId("item")).toHaveAttribute("data-item", id, { timeout: LIVE_WAIT_MS });
    await expect(row, "the row the link names is ringed").toHaveAttribute("data-arrived", "true", { timeout: ROW_WAIT_MS });
    await expect(row).toBeInViewport();
    await page.waitForTimeout(FRAMES_MS);
    const frames = await placeFrames(page);
    expect(frames.length, "the frames that drew the list with rows").toBeGreaterThan(0);
    expect(frames[frames.length - 1]?.top ?? 0, "how far the list stands from its top at the row").toBeGreaterThan(0);
    expect(frames.filter((frame) => !frame.seen), "the frames that drew the list without the link's row in view, of " + JSON.stringify(frames.slice(0, 6))).toEqual([]);
  } finally {
    await end();
  }
});

// A row's menu shut by a pointer moves no list (John's report of the page jumping; the coordinator's word of
// 2026-12-03). The control that opened a menu takes the focus back once the menu has shut, and a control given the
// focus is brought into view: where he had scrolled the list away from that row with its menu open, the list came
// back to the row as the menu shut, by a press that asked for no such thing. In a list of joined notices, far
// longer than its scroller, the first row's menu is opened by its More and the list turned away by the wheel.
//
// A press outside the menu, on the foot band, which takes no focus: the menu shuts, the row's More has the focus
// again, and the list stands where the wheel left it. Opened again and turned away again, and shut by Escape: the
// row's More has the focus and is brought into view, since the keyboard's place must be seen
// (src/core/stream/over.ts's openerComesIntoView; src/ui/look/hand.ts). And the filter's panel, beside a detail,
// whose button stands in the list too: shut by a press outside it, the list stands.
test("aRowsMenuShutByAPointerLeavesTheListWhereHeScrolledItAndEscapeBringsItsRowBack", async ({ fresh, guard, browserName }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a wheel, and a pointer that hovers");
  test.setTimeout(STILLNESS_TEST_MS);
  const { page } = await pairIn(fresh, uniqueName("shut"));
  const end = await longStream(page, LONG_ROWS);
  try {
    await openStream(page);
    const rows = page.getByTestId("row"), scroller = scrollerOf(page), first = rows.first(), more = first.getByTestId("row-more");
    await expect.poll(() => rows.count(), { message: "the rows of the long list", timeout: ROW_WAIT_MS }).toBeGreaterThanOrEqual(LONG_ROWS);
    await waitedOut(page, LIST_SETTLE_MS);
    const scrolled = (): Promise<number> => scroller.evaluate((one) => one.scrollTop);
    // Which control has the focus, by its test id and the item of the row it stands in; null while none has.
    const focused = (): Promise<{ id: string | null; item: string | null } | null> => page.evaluate(() => {
      const active = document.activeElement;
      return active === null || active === document.body ? null : { id: active.getAttribute("data-testid"), item: active.closest("[data-item]")?.getAttribute("data-item") ?? null };
    });
    const item = (await first.getAttribute("data-item")) ?? "";
    // With the list at its top, the first row's menu opened by its More, or the filter's panel by its button; and the
    // list turned away by the wheel, under what stands open, until it has stood still: how far it then stands.
    const openedAndTurnedAway = async (what: "menu" | "panel" = "menu"): Promise<number> => {
      const opener = what === "menu" ? more : page.getByTestId("filter-open"), opened = what === "menu" ? first.getByTestId("row-menu") : page.getByTestId("filter-sheet");
      await scroller.evaluate((one) => { one.scrollTop = 0; });
      await expect.poll(scrolled).toBe(0);
      await waitedOut(page, 0);
      if (what === "menu") await first.hover();
      await opener.click();
      await expect(opened).toBeVisible();
      // The wheel is turned with the pointer over the list, lower down: where it rested on the More it had pressed, WebKit turned no list by it (seen 2026-12-03).
      const box = await scroller.boundingBox();
      if (box === null) throw new Error("the list's scroller is not drawn");
      await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.75);
      await page.mouse.wheel(0, 600);
      await expect.poll(scrolled, { message: "the list turned by the wheel" }).toBeGreaterThan(100);
      let at = await scrolled();
      await expect.poll(async () => { const was = at; at = await scrolled(); return at === was; }, { message: "the list stands still", intervals: [150] }).toBe(true);
      await expect(opened, "what was opened stands open while the list is turned").toHaveCount(1);
      await expect(opener, "the control that opened it is out of view").not.toBeInViewport();
      return at;
    };

    // Shut by a press outside it, on a part that takes no focus: the focus is the opener's, and the list has not moved.
    const away = await openedAndTurnedAway();
    await page.getByTestId("foot-band").click({ position: { x: 4, y: 4 } });
    await expect(page.getByTestId("row-menu")).toHaveCount(0);
    await expect.poll(focused, { message: "the control with the focus once the menu has shut by a press" }).toEqual({ id: "row-more", item });
    await waitedOut(page, 0);
    expect(await scrolled(), "the list, after a press shut the menu").toBe(away);
    await expect(more).not.toBeInViewport();

    // Shut by Escape: the focus is the opener's, and the opener is brought into view.
    const again = await openedAndTurnedAway();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("row-menu")).toHaveCount(0);
    await expect.poll(focused, { message: "the control with the focus once Escape has shut the menu" }).toEqual({ id: "row-more", item });
    await expect(more, "the row's More, after Escape").toBeInViewport();
    expect(await scrolled(), "the list, after Escape shut the menu").toBeLessThan(again);

    // The filter's panel, which the same rule shuts and whose button stands in the list: shut by a press outside it, the
    // button has the focus again and the list has not moved.
    const third = await openedAndTurnedAway("panel");
    await page.getByTestId("foot-band").click({ position: { x: 4, y: 4 } });
    await expect(page.getByTestId("filter-sheet")).toHaveCount(0);
    await expect.poll(focused, { message: "the control with the focus once the panel has shut by a press" }).toEqual({ id: "filter-open", item: null });
    await waitedOut(page, 0);
    expect(await scrolled(), "the list, after a press shut the filter's panel").toBe(third);
    // The filter's form was drawn once: WebKit's own reports for its selects are taken out of the guard.
    await takeSelectReports(guard, browserName, 1);
  } finally {
    await end();
  }
});

// A row's menu with no room under its row (the polish wave's audit 2, row 1; `menuHangs` of
// src/core/stream/selection.ts, `placeRowMenu` of src/ui/stream/RowMenu.tsx): in a long list scrolled to its end,
// the menu of the last row would hang below the scroller's foot, where the list cuts it. It hangs above the row's
// buttons instead, whole within the scroller's box, and opening it scrolls the list by nothing and makes it no
// longer; and so by a right click, with a mouse. The menu of the list's first row, which has room, hangs under
// its row as before. On a phone the menu is opened by the More a swipe from the row's end leaves.
test("aRowsMenuWithNoRoomUnderItHangsAboveItsRow", async ({ fresh }, info) => {
  test.setTimeout(STILLNESS_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const { page } = await pairIn(fresh, uniqueName("hangs"));
  const end = await longStream(page, LONG_ROWS);
  try {
    await openStream(page);
    const rows = page.getByTestId("row"), scroller = scrollerOf(page);
    await expect.poll(() => rows.count(), { message: "the rows of the long list", timeout: ROW_WAIT_MS }).toBeGreaterThanOrEqual(LONG_ROWS);
    await waitedOut(page, LIST_SETTLE_MS);
    // The menu of `row`, opened by its More: under a pointer that hovers, or left by a swipe from the row's end.
    const openMenu = async (row: Locator): Promise<void> => {
      if (phone) {
        const box = await row.boundingBox();
        if (box === null) throw new Error("the row is not drawn");
        // Past one button's width (SWIPE_BUTTON_PX of src/core/stream/swipe.ts), so that the lift leaves the buttons showing.
        const lift = await swipe(row, box.x + box.width - 40, -96);
        await lift();
        // The lift lets the buttons slide in from the window's edge, some 200 ms: the tap waits until a touch at the More's
        // middle reaches it. Sent while the More was still outside the window, Playwright scrolled the list to bring it in
        // (chromium-phone, by 92 px in seven runs of eight), and the list no longer stood where the case had put it.
        const more = row.getByTestId("swipe-more");
        await expect.poll(() => more.evaluate((one) => {
          const at = one.getBoundingClientRect();
          return one.contains(document.elementFromPoint(at.left + at.width / 2, at.top + at.height / 2));
        }), "the More the swipe left, where a touch reaches it").toBe(true);
        await more.tap();
      } else {
        await row.hover();
        await row.getByTestId("row-more").click();
      }
      await expect(row.getByTestId("row-menu")).toBeVisible();
    };
    // Where the open menu stands against its scroller's box, and where the scroller stands.
    const stands = (): Promise<{ place: string | null; cutBelow: number; cutAbove: number; top: number; height: number }> => page.getByTestId("row-menu").evaluate((menu) => {
      const box = menu.closest(".scroll");
      if (box === null) throw new Error("the menu stands in no scroller");
      const own = menu.getBoundingClientRect(), frame = box.getBoundingClientRect();
      return { place: menu.getAttribute("data-place"), cutBelow: Math.max(0, own.bottom - frame.bottom), cutAbove: Math.max(0, frame.top - own.top), top: box.scrollTop, height: box.scrollHeight };
    });
    const scrolled = (): Promise<{ top: number; height: number }> => scroller.evaluate((one) => ({ top: one.scrollTop, height: one.scrollHeight }));

    // The last row, at the list's end: its menu hangs above it, whole, and the list neither moved nor grew.
    expect(await toTheListsEnd(page), "how far the list is scrolled at its end").toBeGreaterThan(0);
    const before = await scrolled();
    await openMenu(rows.last());
    const low = await stands();
    expect(low, "the last row's menu, of " + JSON.stringify(before)).toEqual({ place: "above", cutBelow: 0, cutAbove: 0, top: before.top, height: before.height });
    await expect(rows.last().getByTestId("row-menu")).toBeInViewport({ ratio: 1 });
    if (!phone) {
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("row-menu")).toHaveCount(0);
      // And by a right click on the row.
      await rows.last().getByTestId("row-open").click({ button: "right", position: ROW_START });
      await expect(rows.last().getByTestId("row-menu")).toBeVisible();
      expect(await stands(), "the last row's menu by a right click").toEqual({ place: "above", cutBelow: 0, cutAbove: 0, top: before.top, height: before.height });
      await page.keyboard.press("Escape");
    } else {
      // A touch away from the menu shuts it.
      const lift = await holdPointer(page, page.getByTestId("stream-title"), true);
      await lift();
    }
    await expect(page.getByTestId("row-menu")).toHaveCount(0);
    // Once the shut is painted, a frame later, the control that opened the menu has the focus again (StreamScreen.tsx),
    // and a control given the focus is brought into view: the list is scrolled from here only after that has run, or
    // the focus would bring it back to its end (Firefox, one run in ten).
    await waitedOut(page, 0);

    // The first row, at the list's top: its menu has room under it, and hangs there.
    await scroller.evaluate((one) => { one.scrollTop = 0; });
    await expect.poll(() => scroller.evaluate((one) => one.scrollTop)).toBe(0);
    await openMenu(rows.first());
    const high = await stands();
    expect({ place: high.place, cutBelow: high.cutBelow, top: high.top }, "the first row's menu").toEqual({ place: null, cutBelow: 0, top: 0 });
  } finally {
    await end();
  }
});
