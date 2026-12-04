// A session's pane end to end (S6.9; C3.2; the design's 7.8 and section 11,
// "Two pages of one browser"), against the fixture fleet, in both engines.
// One view of the device reads a pane at a time, under the lock `pane`: a
// second window draws the other-window line and reads nothing until Show it
// here moves the reading to it, and a view that took the pane keeps it until
// another asks (the plan's Review Focus 3). A hidden tab reads no pane. Copy
// gives the command that attaches a terminal to the session, on hera and
// through ssh on another host, says `Copied` in the button's place for the
// time core gives the word, and is offered again once a page that was
// hidden has read the fleet anew. The pane's text stands in a box that
// scrolls by itself and opens at its foot, with no field anywhere; and that
// box, while it has the focus, keeps the arrow keys from the list beside it.
// And a pane pushed over an item takes no key that answers that item, marks
// it read or moves its pass (case 12 of the reviews' list; web/README.md,
// "The cases the reviews' fixes owe, by number").
//
// The two-window test opens two pages in the worker's profile, a persistent
// context: `page`, and `second` beside it, which are two tabs of one device.
// hera gives a device one read of a pane a second and thirty a minute, which
// one view at 2 s spends whole: a read made within a second of the view that
// read before it is answered 429, with the browser's line in the console.
// A tab's lease keeps the reads of its own views apart by more than that
// second (PANE_HANDOVER_MS of src/core/side/paneLease.ts): a view that
// takes the pane over waits the whole hand-over before its first read; a
// view that finds the lock free waits what is left of it since its tab last
// let the pane go; and a lease counts its own making as a letting go, so a
// page just loaded, as after a reload on a pane or at a test's start, asks
// for its first pane no sooner than a hand-over after it was loaded, the
// page before it having read no later than that. And each read is told to
// the device's other windows (`{"t":"pane-read","at":...}` on the channel,
// since the parity pass's Task 26), so that a view which finds the lock free
// waits out the hand-over since the latest read it knows of, another
// window's among them. So every test here holds that hera served every read
// of a pane its page made, the reload's own among them, and none lets time
// pass before its first pane: the two-window test too, of both its windows,
// which until the parity pass's Task 35 allowed itself one read that met a
// hand-over's second. It ends with the case that the telling is for: one
// window leaves the pane just as it asks for a read, and the other opens the
// pane at once.
//
// The run has one fleet, which the four projects use one after another.
// Nothing here types into a pane, sets the fleet or opens a chat, and every
// pane is left by its own way back, so that no read of it runs on. The one
// thing asked of the fleet is dev-menu's menu, for the case of the keys
// under a pane, which leaves that menu open as it found it. The panes
// read are dev-menu's, one of the fleet's five, dev-positron's, for its
// heading alone, and dev-remote-shell's, a session with no pane of its own,
// which is opened for Copy's text alone.
import type { Locator, Page } from "@playwright/test";
import { COPY_SAID_MS } from "../src/core/side/copySaid";
import { PANE_EVERY_MS } from "../src/core/side/pane";
import { PANE_HANDOVER_MS } from "../src/core/side/paneLease";
import { expect, LIVE_WAIT_MS, paced, test as paired } from "./fixtures";
import { readEnv } from "./support/env";
import { MENU_OPEN, openForm, paneText } from "./support/fleet";
import { openFleet, openSession, paneRequests, sessionRow } from "./support/fleetPage";
import { ACT_WAIT_MS, HAND_MS, itemWrites, member, openItem, openStream, setVisibility, watch } from "./support/page";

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

// A fixture session with a pane of its own, and one of the remote host's, which has none.
const MENU = "dev-menu", REMOTE_SHELL = "dev-remote-shell", REMOTE = "dev-remote";
// The fleet's one session of the Positron group, which has a pane of its own too.
const POSITRON = "dev-positron";
// The two lines of 7.8, as the design writes them.
const OPEN_ELSEWHERE = "The terminal view is open in another window.";
const SHOW_IT_HERE = "Show it here";
// Copy's own word, and the word it says in its place once the browser took a copy (C11.7; John's decision J46).
const COPY = "Copy", COPIED_SAID = "Copied";
// What hera answers a read it serves.
const SERVED = 200;

// How long each window is watched for its reads of the pane, and how many
// the one view that reads makes meanwhile: one each 2 s and the time hera
// takes to answer it, so six where hera is quick, and from four to seven
// with the machine's load allowed for.
const WATCH_MS = 12_000;
const READS_LEAST = 4, READS_MOST = 7;
// Within how long of Show it here, and of a page shown again, the view reads: the hand-over's second, and hera's answer.
const TURN_WAIT_MS = 5_000;
// How long a view that draws the other-window line is watched after the view that read has gone: past a read's 2 s and the hand-over's second.
const STAYS_MS = PANE_EVERY_MS + PANE_HANDOVER_MS;
// How long a hidden page is watched for a read of the pane: three of a view's reads.
const HIDDEN_WATCH_MS = 3 * PANE_EVERY_MS;
// The two-window test's whole time: two loads, the three watches and the turns.
const TWO_WINDOWS_MS = 240_000;
// How tall the window of the scroll's test is, in CSS pixels: short enough that the pane's text is taller than its box.
const SHORT_WINDOW_PX = 480;
// How near its foot a pane's box counts as at it, in CSS pixels (staysAtFoot of src/core/side/pane.ts).
const FOOT_SLACK_PX = 2;
// The name, on a page's `window`, of what the recorder of copies keeps, and of what the recorder of keys keeps.
const COPIED = "e2ePaneCopied", KEYS = "e2ePaneKeys", SAID = "e2ePaneSaid";
// The two arrow keys the last test presses in the pane's box.
const ARROWS: readonly string[] = ["ArrowUp", "ArrowDown"];
// How many presses of a key the pane's box is given to be scrolled by it, and how long after each press it has to
// have moved (scrolledByAKey).
const SCROLL_PRESSES = 5;
const SCROLLED_WITHIN_MS = 1_000;
const LOOK_EVERY_MS = 50;
// How long a test looks for a request that must not have gone.
const NOTHING_SENT_MS = 1_500;
// The lock that the one view which reads a pane holds (src/core/ports.ts, LOCK_PANE).
const PANE_LOCK = "pane";
// How often a test looks for a window's next read of the pane, where it acts at that read.
const READ_SEEN_MS = 25;

// The pane's screen, and its text.
function pane(page: Page): Locator {
  return page.getByTestId("pane");
}
function text(page: Page): Locator {
  return page.getByTestId("pane-text");
}

// The pane of the session `title`, opened as John opens it: the Fleet, the
// session's row, and Pane on its detail. The session's id. Nothing is waited
// for before Pane is pressed: the page's own lease keeps its first read of a
// pane a hand-over from its load.
async function openPane(page: Page, title: string): Promise<string> {
  await openFleet(page);
  const id = await openSession(page, title);
  await page.getByTestId("detail-pane").click();
  await expect(pane(page)).toHaveAttribute("data-session", id);
  return id;
}

// The page's view reads the pane, and draws its text.
async function reads(page: Page, within?: number): Promise<void> {
  await expect(pane(page)).toHaveAttribute("data-turn", "reading", within === undefined ? {} : { timeout: within });
  await expect(text(page)).not.toBeEmpty();
  await expect(page.getByTestId("pane-elsewhere")).toHaveCount(0);
}

// How many hold the lock `pane` now among the pages of the origin, as the browser of `page` says.
function paneHolders(page: Page): Promise<number> {
  return page.evaluate(async (name) => ((await navigator.locks.query()).held ?? []).filter((lock) => lock.name === name).length, PANE_LOCK);
}

// hera served every read of a pane among `seen` (paneRequests): none met its second for a device's captures.
function allServed(seen: { statuses: readonly number[] }): void {
  expect(seen.statuses.filter((status) => status !== SERVED), "the reads of a pane that hera did not serve").toEqual([]);
}

// The page's view draws the other-window line with Show it here, and no text.
async function drawsTheLine(page: Page, within?: number): Promise<void> {
  await expect(pane(page)).toHaveAttribute("data-turn", "elsewhere", within === undefined ? {} : { timeout: within });
  await expect(page.getByTestId("pane-elsewhere")).toHaveText(OPEN_ELSEWHERE);
  await expect(page.getByTestId("pane-show-here")).toHaveText(SHOW_IT_HERE);
  await expect(text(page)).toHaveCount(0);
}

// In the page: from now on what the page writes to the clipboard is kept, in
// order, and goes nowhere else: the clipboard's own `writeText` is replaced,
// and where the browser gives the page no clipboard one that keeps is given.
function recordCopies(name: string): void {
  const copied: string[] = [];
  Reflect.set(window, name, copied);
  const writeText = (written: string): Promise<void> => {
    copied.push(written);
    return Promise.resolve();
  };
  const clipboard: Clipboard | undefined = navigator.clipboard;
  if (clipboard === undefined) Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  else Object.defineProperty(clipboard, "writeText", { configurable: true, value: writeText });
}

// In the page: from now on each text that the control `testid` reads is kept, in order, the text it reads now
// first: a word that stands for 2 s is then read whatever the machine's load, and not looked for inside its time.
function recordTexts(p: { testid: string; name: string }): void {
  const control = document.querySelector('[data-testid="' + p.testid + '"]');
  if (control === null) throw new Error("the page draws no control " + p.testid);
  const read: string[] = [(control.textContent ?? "").trim()];
  Reflect.set(window, p.name, read);
  new MutationObserver(() => {
    const text = (control.textContent ?? "").trim();
    if (text !== read.at(-1)) read.push(text);
  }).observe(control, { subtree: true, childList: true, characterData: true });
}

// The texts that Copy has read since they were recorded, in order.
async function saidByCopy(page: Page): Promise<string[]> {
  const kept: unknown = await page.evaluate((name): unknown => Reflect.get(window, name), SAID);
  return Array.isArray(kept) ? kept.map(String) : [];
}

// What the page has copied so far, in order.
async function copies(page: Page): Promise<string[]> {
  const kept: unknown = await page.evaluate((name): unknown => Reflect.get(window, name), COPIED);
  return Array.isArray(kept) ? kept.map(String) : [];
}

// In the page: from now on every key that is pressed is kept, in order, with
// whether the page took it from the browser (`preventDefault`): that is read
// in a task of its own, once every listener of the page has had the event.
function recordKeys(name: string): void {
  const pressed: [string, boolean][] = [];
  Reflect.set(window, name, pressed);
  window.addEventListener("keydown", (event) => {
    setTimeout(() => pressed.push([event.key, event.defaultPrevented]), 0);
  }, true);
}

// The keys among `keys` that the page was pressed so far, each with whether the page took it from the browser.
async function pressed(page: Page, keys: readonly string[]): Promise<[string, boolean][]> {
  const kept: unknown = await page.evaluate((name): unknown => Reflect.get(window, name), KEYS);
  return (Array.isArray(kept) ? kept : []).map((one: unknown): [string, boolean] => [String(member(one, "0")), member(one, "1") === true]).filter(([key]) => keys.includes(key));
}

// A key that is the pane's box's, pressed with the box focused until the browser has scrolled the box by it:
// how many presses that took. `press` is the key as Playwright names it, `key` as its event does, and `moved`
// says whether the box stands where the key's scroll would have brought it.
//
// Two things are held, and only the second is given more than one press. The client's own rule is required of
// every press: the page leaves the key to the browser, which the recorder of keys says of each press so far
// (`defaultPrevented` false, read once every listener of the page has had the event). What the browser then does
// with a key that the page left alone is the engine's: Chromium was seen to scroll the focused box by neither Up
// nor Shift-Space once in a while, with the key recorded as left alone, and to scroll it by the next press of the
// same key (three runs of five in chromium-desktop, the parity pass's Task 35; and one first Up in twelve runs of
// the fix wave's Task 56, which recorded the box meanwhile: that press brought no scroll event, and the page
// wrote nothing to the box's `scrollTop`, so it was no pin of the box to its foot). So that the box scrolls by
// the key is held by the first press that scrolls it among SCROLL_PRESSES, each given SCROLLED_WITHIN_MS. A page
// that takes the key from the browser fails at that press; a box that no press of the key scrolls, one that
// cannot be scrolled or cannot take the focus among them, fails here after the last.
async function scrolledByAKey(page: Page, press: string, key: string, moved: () => Promise<boolean>, what: string): Promise<number> {
  for (let presses = 1; presses <= SCROLL_PRESSES; presses += 1) {
    await page.keyboard.press(press);
    await expect.poll(() => pressed(page, [key]), what + ", press " + String(presses) + ", and whether the page took any press of it from the browser")
      .toEqual(Array.from({ length: presses }, () => [key, false]));
    for (const until = Date.now() + SCROLLED_WITHIN_MS; Date.now() < until; await page.waitForTimeout(LOOK_EVERY_MS)) if (await moved()) return presses;
  }
  expect(await moved(), what + ": the pane's box was scrolled by one of " + String(SCROLL_PRESSES) + " presses that the page left to the browser").toBe(true);
  return SCROLL_PRESSES;
}

// In the page: how the pane's text and its box stand. The text's computed
// `white-space` and `user-select`, by whichever name the engine has the
// second under; the box's offset, its own height and its text's; whether
// the document is wider than the window; and how many fields the pane's
// screen holds, an element whose content can be edited among them.
function paneStands(): { whiteSpace: string; userSelect: string; scrollTop: number; clientHeight: number; scrollHeight: number; sideways: boolean; fields: number } {
  const screen = document.querySelector('[data-testid="pane"]'), box = document.querySelector('[data-testid="pane-scroll"]');
  const drawn = document.querySelector('[data-testid="pane-text"]');
  if (screen === null || box === null || drawn === null) throw new Error("the pane's screen draws no text");
  const style = getComputedStyle(drawn);
  return {
    whiteSpace: style.getPropertyValue("white-space"),
    userSelect: style.getPropertyValue("user-select") || style.getPropertyValue("-webkit-user-select"),
    scrollTop: box.scrollTop, clientHeight: box.clientHeight, scrollHeight: box.scrollHeight,
    sideways: document.documentElement.scrollWidth > innerWidth,
    fields: screen.querySelectorAll("input, textarea, select, [contenteditable]").length,
  };
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("thePaneIsOpenInOneWindowAtATime", async ({ page: a, second: b }) => {
  test.setTimeout(TWO_WINDOWS_MS);
  const readsOfA = paneRequests(a), readsOfB = paneRequests(b);
  // How many reads of the pane each window begins while both are watched for WATCH_MS.
  const watched = async (): Promise<{ a: number; b: number }> => {
    const from = { a: readsOfA.times.length, b: readsOfB.times.length };
    await a.waitForTimeout(WATCH_MS);
    return { a: readsOfA.times.length - from.a, b: readsOfB.times.length - from.b };
  };

  // The first window reads the pane; the second, at the same pane, draws the line and reads nothing.
  const id = await openPane(a, MENU);
  await reads(a);
  expect(await openPane(b, MENU)).toBe(id);
  await drawsTheLine(b);
  const first = await watched();
  expect(first.b, "the reads of the pane by the window that draws the line").toBe(0);
  expect(first.a, "the reads of the pane by the window that reads").toBeGreaterThanOrEqual(READS_LEAST);
  expect(first.a).toBeLessThanOrEqual(READS_MOST);
  allServed(readsOfA);
  allServed(readsOfB);

  // Show it here moves the reading: the second reads, and the first draws the line and no text.
  await b.getByTestId("pane-show-here").click();
  await reads(b, TURN_WAIT_MS);
  await drawsTheLine(a, TURN_WAIT_MS);
  const second = await watched();
  expect(second.a, "the reads of the pane by the window the pane was taken from").toBe(0);
  expect(second.b, "the reads of the pane by the window that took it").toBeGreaterThanOrEqual(READS_LEAST);
  expect(second.b).toBeLessThanOrEqual(READS_MOST);

  // The second window leaves the pane: the first never takes it by itself, and reads again once it is asked to.
  await b.getByTestId("pane-back").click();
  await expect(pane(b)).toHaveCount(0);
  const before = readsOfA.times.length;
  await a.waitForTimeout(STAYS_MS);
  await drawsTheLine(a);
  expect(readsOfA.times.length - before, "the reads of the pane by a window that was not asked to show it").toBe(0);
  await a.getByTestId("pane-show-here").click();
  await reads(a, TURN_WAIT_MS);
  await expect(a.getByTestId("pane-line"), "the view shows no line of a read that hera refused").toHaveCount(0);

  // A window that opens the pane within hera's second of another window's read (the parity pass's Task 26). The
  // first window leaves the pane just as it asks for a read; and the second, on the session's detail since it left
  // its own pane, opens the pane at once, the lock free. Its own tab let the pane go long ago, so only the read
  // that the first window told on the channel keeps its first read a hand-over away: hera serves it.
  const askedByA = readsOfA.times.length;
  await expect.poll(() => readsOfA.times.length, { message: "the first window's next read of the pane", timeout: TURN_WAIT_MS, intervals: [READ_SEEN_MS] })
    .toBeGreaterThan(askedByA);
  await a.getByTestId("pane-back").click();
  await expect(pane(a)).toHaveCount(0);
  await expect.poll(() => paneHolders(b), { message: "the lock is free once the first window has left the pane", intervals: [READ_SEEN_MS] }).toBe(0);
  await b.getByTestId("detail-pane").click();
  await reads(b, TURN_WAIT_MS);
  await expect(b.getByTestId("pane-line"), "the view shows no line of a read that hera refused").toHaveCount(0);
  await b.getByTestId("pane-back").click();
  await expect(pane(b)).toHaveCount(0);

  // Over the whole test hera served every read of either window, the first one after each hand-over among them and
  // the second window's at the end: none met hera's second for a device's captures, so the browser wrote no line
  // for a 429, and the guard's lists hold nothing, which the guard itself holds the test to.
  allServed(readsOfA);
  allServed(readsOfB);
});

test("aHiddenTabPollsNoPane", async ({ page }) => {
  const seen = paneRequests(page);
  await openPane(page, MENU);
  await reads(page);
  // Copy is offered: the fleet, which an open pane reads as any view of it does, has said which host the session is on.
  const copy = page.getByTestId("pane-copy");
  await expect(copy).toBeEnabled({ timeout: LIVE_WAIT_MS });

  // Hidden, the page is covered, its view shows no pane and keeps no text, and it asks hera for none.
  await setVisibility(page, "hidden");
  await expect(page.getByTestId("cover")).toBeVisible();
  await expect(pane(page)).toHaveAttribute("data-turn", "away");
  await expect(text(page)).toHaveCount(0);
  const hiddenAt = seen.times.length;
  await page.waitForTimeout(HIDDEN_WATCH_MS);
  expect(seen.times.length - hiddenAt, "the reads of the pane that a hidden page began").toBe(0);

  // Shown again, it reads, and the text is back, read anew.
  await setVisibility(page, "visible");
  await expect(page.getByTestId("cover")).toBeHidden();
  await reads(page, TURN_WAIT_MS);
  expect(seen.times.length, "the reads of the pane, with the one made at the return").toBeGreaterThan(hiddenAt);
  // The hide emptied the fleet, the session's host with it; the pane on top reads the fleet again, and Copy is
  // offered again. In one column no other view of the fleet stands under the pane to read it.
  await expect(copy).toBeEnabled({ timeout: LIVE_WAIT_MS });
  await page.getByTestId("pane-back").click();
  await expect(pane(page)).toHaveCount(0);
  allServed(seen);
});

test("copyGivesTheAttachCommand", async ({ page }, info) => {
  const seen = paneRequests(page);
  // A session on hera: the command as John's own terminal runs it.
  const id = await openPane(page, MENU);
  await page.evaluate(recordCopies, COPIED);
  // Copy is drawn once the session's host is known, a frame or more after the pane opens (PaneScreen.tsx): until 2026-12-04 it stood there disabled meanwhile.
  await expect(page.getByTestId("pane-copy")).toBeEnabled({ timeout: LIVE_WAIT_MS });
  await page.evaluate(recordTexts, { testid: "pane-copy", name: SAID });
  await page.getByTestId("pane-copy").click();
  await expect.poll(() => copies(page), "what Copy put on the clipboard").toEqual(["agent-deck session attach " + id]);
  // The button says that the copy was taken, in its own place, and reads Copy again once the word has had its time.
  await expect.poll(() => saidByCopy(page), { message: "what the button read, from before the tap", timeout: COPY_SAID_MS + ACT_WAIT_MS }).toEqual([COPY, COPIED_SAID, COPY]);
  await page.getByTestId("pane-back").click();
  await page.getByTestId("detail-back").click();
  await expect(page.getByTestId("session-detail")).toHaveCount(0);

  // A session on another host: its pane is opened for Copy alone, by P on its selected row beside the list, and by
  // the detail's Pane in one column. The command goes through ssh, whatever the pane itself reads.
  let remote: string;
  const begun = seen.times.length;
  if (info.project.name.endsWith("-phone")) {
    remote = await openSession(page, REMOTE_SHELL);
    await page.getByTestId("detail-pane").click();
  } else {
    // The row is selected by opening it, and stays so once its detail has gone.
    remote = await openSession(page, REMOTE_SHELL);
    await page.getByTestId("detail-back").click();
    await expect(page.getByTestId("session-detail")).toHaveCount(0);
    await expect(sessionRow(page, REMOTE_SHELL)).toHaveAttribute("data-selected", "true");
    await page.keyboard.press("p");
  }
  await expect(pane(page)).toHaveAttribute("data-session", remote);
  expect(remote).not.toBe(id);
  await page.getByTestId("pane-copy").click();
  await expect.poll(() => copies(page), "what the two Copies put on the clipboard")
    .toEqual(["agent-deck session attach " + id, "ssh -t " + REMOTE + " agent-deck session attach " + remote]);
  // The second pane is read before it is left, and its read answered: opened straight after the first was left, it
  // waited the hand-over's second first, so that hera serves it.
  await expect.poll(() => seen.times.length > begun && seen.statuses.length === seen.times.length, { message: "the second pane's first read is begun, and answered", timeout: TURN_WAIT_MS })
    .toBe(true);
  await page.getByTestId("pane-back").click();
  await expect(pane(page)).toHaveCount(0);
  // Two openings of a pane, the second straight after the first was left: hera served every read of both.
  allServed(seen);
});

// John's J63 (2026-11-24; the parity pass's Task 49): a pane's heading names its session beside `Pane`, by the
// session's title as the fleet's row has it; and for a Positron session it reads `Positron item` in the name's
// place, as the page's title does, so that the bar holds nothing of that session's name.
test("aPanesHeadingNamesItsSessionAndAPositronSessionsReadsPositronItem", async ({ page }) => {
  const title = page.getByTestId("pane-title"), named = page.getByTestId("pane-session");
  await openPane(page, MENU);
  await expect(title).toHaveText("Terminal view dev-menu");
  await expect(named).toHaveText("dev-menu");
  await page.getByTestId("pane-back").click();
  await page.getByTestId("detail-back").click();
  await expect(page.getByTestId("session-detail")).toHaveCount(0);

  await openPane(page, POSITRON);
  await expect(title).toHaveText("Terminal view Positron item");
  await expect(named).toHaveText("Positron item");
  await expect(pane(page).locator("header.bar"), "the pane's bar names nothing of the session").not.toContainText(POSITRON);
  await expect(page).toHaveTitle("Positron item");
  await page.getByTestId("pane-back").click();
  await expect(pane(page)).toHaveCount(0);
});

test("thePaneScrollsInItsOwnBoxAndOpensAtItsFoot", async ({ page }) => {
  const seen = paneRequests(page);
  // A window short enough that the pane's text is taller than its box.
  const size = page.viewportSize();
  if (size === null) throw new Error("the project gives its pages no window");
  await page.setViewportSize({ width: size.width, height: SHORT_WINDOW_PX });
  try {
    await openPane(page, MENU);
    await reads(page);
    const stands = await page.evaluate(paneStands);
    // The text is kept as written, a line never folded, and can be selected.
    expect(stands.whiteSpace).toBe("pre");
    expect(stands.userSelect).not.toBe("none");
    // The box holds more than it shows, and opened at its foot, where a terminal's prompt is.
    expect(stands.scrollHeight, "the pane's text is taller than its box").toBeGreaterThan(stands.clientHeight + FOOT_SLACK_PX);
    expect(stands.scrollHeight - (stands.scrollTop + stands.clientHeight), "how far the box stands from its foot").toBeLessThanOrEqual(FOOT_SLACK_PX);
    // The pane pans inside its box: the document is no wider than the window.
    expect(stands.sideways, "the document scrolls sideways").toBe(false);
    // Nothing is typed into a session from here.
    expect(stands.fields, "the fields of the pane's screen").toBe(0);
    await page.getByTestId("pane-back").click();
    await expect(pane(page)).toHaveCount(0);
  } finally {
    await page.setViewportSize(size);
  }
  allServed(seen);
});

test("aReloadOnAPaneIsServedItsFirstRead", async ({ page }) => {
  const seen = paneRequests(page);
  const id = await openPane(page, MENU);
  await reads(page);

  // The page is loaded again straight after hera answered a read of the pane: the page before the load could
  // have read no later than that.
  await paced(page);
  const answered = seen.statuses.length;
  await expect.poll(() => seen.statuses.length, { message: "a read of the pane is answered", timeout: TURN_WAIT_MS }).toBeGreaterThan(answered);
  const begun = seen.times.length, loadedAt = Date.now();
  await page.reload();
  await expect(pane(page)).toHaveAttribute("data-session", id, { timeout: LIVE_WAIT_MS });
  await reads(page, LIVE_WAIT_MS);

  // The new page's first read was begun no sooner than a hand-over after its load began, which is before its
  // lease was made; and hera served it, as every read of the pane before and after the load.
  expect(seen.times.length, "the reads of the pane after the load").toBeGreaterThan(begun);
  expect((seen.times[begun] ?? 0) - loadedAt, "how long after the load began the pane was first asked for, in ms").toBeGreaterThanOrEqual(PANE_HANDOVER_MS);
  await page.getByTestId("pane-back").click();
  await expect(pane(page)).toHaveCount(0);
  allServed(seen);
});

test("theArrowsScrollAFocusedPaneAndNotTheListBesideIt", async ({ page, browserName }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a keyboard, and the Fleet's list beside the pane");
  const seen = paneRequests(page);
  // A window short enough that the pane's text is taller than its box.
  const size = page.viewportSize();
  if (size === null) throw new Error("the project gives its pages no window");
  await page.setViewportSize({ width: size.width, height: SHORT_WINDOW_PX });
  try {
    const id = await openPane(page, MENU);
    await reads(page);
    const box = page.getByTestId("pane-scroll"), chosen = page.locator('[data-testid="fleet"] tr[data-row][data-selected="true"]');
    // How far the box stands from its foot, in CSS pixels: read against the text as it then is, so that a line
    // the pane gained between two looks is no move of the box's.
    const fromFoot = (): Promise<number> => box.evaluate((drawn) => drawn.scrollHeight - (drawn.scrollTop + drawn.clientHeight));
    const stands = await page.evaluate(paneStands);
    expect(stands.scrollHeight, "the pane's text is taller than its box").toBeGreaterThan(stands.clientHeight + FOOT_SLACK_PX);
    expect(stands.scrollTop, "the box opened at its foot, below its top").toBeGreaterThan(0);
    expect(await fromFoot(), "how far the box stands from its foot").toBeLessThanOrEqual(FOOT_SLACK_PX);
    // The list beside the pane has its session's row selected, and that row alone.
    await expect(chosen).toHaveAttribute("data-row", "session:" + id);
    await page.evaluate(recordKeys, KEYS);

    // Up and then Down, with the box focused, are the box's: the page leaves each key to the browser, the list's
    // selection stays where it was, and the focus stays in the box. The selected row may be the list's first, from
    // which Up has no row to go to: Down is the press that would have moved the list.
    await box.focus();
    await expect(box).toBeFocused();
    // What the browser does with a key that the page left to it is the engine's. Chromium scrolls the focused box
    // by a line, by a press of Up among a handful (scrolledByAKey). Playwright's WebKit does not scroll it by an
    // arrow, though the key reached the box and the page left it alone, and does by Shift-Space and by Page Up
    // (seen in this run's engine, WebKit 27.2, headless): there Up is pressed once, for the client's rule alone,
    // and the box's scroll by a key is held by Shift-Space, below.
    let ups = 1;
    if (browserName === "webkit") await page.keyboard.press("ArrowUp");
    else ups = await scrolledByAKey(page, "ArrowUp", "ArrowUp", async () => (await fromFoot()) > FOOT_SLACK_PX, "Up");
    const upsLeft: [string, boolean][] = Array.from({ length: ups }, () => ["ArrowUp", false]);
    await expect.poll(() => pressed(page, ARROWS), "Up, and whether the page took it from the browser").toEqual(upsLeft);
    await page.keyboard.press("ArrowDown");
    await expect.poll(() => pressed(page, ARROWS), "Up and Down, and whether the page took either from the browser").toEqual([...upsLeft, ["ArrowDown", false]]);
    await page.waitForTimeout(PANE_EVERY_MS);
    await expect(chosen).toHaveAttribute("data-row", "session:" + id);
    await expect(pane(page)).toHaveAttribute("data-session", id);
    await expect(box).toBeFocused();

    // Shift-Space, the box's too, scrolls it back by a page in both engines, by a press among a handful, and moves nothing else.
    const before = await fromFoot();
    const spaces = await scrolledByAKey(page, "Shift+Space", " ", async () => (await fromFoot()) > Math.max(before, FOOT_SLACK_PX), "Shift-Space");
    info.annotations.push({ type: "measured", description: "presses until the pane's box was scrolled: Up " + (browserName === "webkit" ? "not held in WebKit" : String(ups)) + ", Shift-Space " + String(spaces) });
    await expect(page.locator('[data-testid="fleet"] tr[data-row][data-selected="true"]')).toHaveCount(1);
    await expect(chosen).toHaveAttribute("data-row", "session:" + id);
    await expect(box).toBeFocused();
    await page.getByTestId("pane-back").click();
    await expect(pane(page)).toHaveCount(0);
  } finally {
    await page.setViewportSize(size);
  }
  allServed(seen);
});

// Case 12 of the reviews' list (the design, section 8; `paneKey` of src/core/app/keyMap.ts and `frontOf` of
// src/ui/keys.ts): the pane of dev-menu's session pushed over dev-menu's question, a routine one that a digit
// answers and E marks read on its own screen. Under the pane a digit, Y and E write nothing to any item. J is the
// list's beside the pane from 700, as the README's "Keys, since the parity pass's Task 25" has it: it moves the
// keys' own row of that list and nothing of the item, so the pass does not move, the row that reads as selected
// is still the item's, and the pane stands. Escape then goes back from the pane, and the same item shows, with
// its options. dev-menu's menu stands in its pane as it stood.
test("underAPaneADigitYAndESendNothingAndJMovesNothing", async ({ page, profile }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a keyboard, and the list beside the pane");
  openForm(MENU);
  const reads = paneRequests(page), seen = watch(profile.context);
  await openStream(page);
  const id = await openItem(page, MENU);
  const item = page.getByTestId("item"), selected = page.locator('[data-testid="row"][data-selected="true"]');
  await expect(selected).toHaveAttribute("data-item", id);
  await page.waitForTimeout(HAND_MS);
  await page.getByTestId("item-pane").click();
  await expect(pane(page)).toHaveAttribute("data-turn", "reading");
  const session = await pane(page).getAttribute("data-session");
  await expect(item, "the pane stands in the item's place").toHaveCount(0);

  // The keys under the pane: nothing is written, the pane stands, and the item's row is the one that reads as selected.
  for (const key of ["1", "y", "e", "j"]) await page.keyboard.press(key);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(itemWrites(seen), "a digit, Y, E and J under the pane wrote nothing").toEqual([]);
  await expect(pane(page)).toHaveAttribute("data-session", session ?? "");
  await expect(selected).toHaveCount(1);
  await expect(selected).toHaveAttribute("data-item", id);

  // Escape closes the pane: the same item, unanswered.
  await page.keyboard.press("Escape");
  await expect(pane(page)).toHaveCount(0);
  await expect(item).toHaveAttribute("data-item", id);
  await expect(item).toHaveAttribute("data-bar", "options");
  expect(itemWrites(seen), "and Escape wrote nothing").toEqual([]);
  expect(paneText(MENU)).toContain(MENU_OPEN);
  allServed(reads);
});
