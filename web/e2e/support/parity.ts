// What the cases of the parity pass need of a page beyond the earlier
// helpers (support/page.ts): a call answered in hera's place, by a refusal
// in hera's own form or by a proxy's page for a gateway it cannot reach; a
// call held back on its way to hera and let go; the
// two surveys of the controls a screen draws, those that have no name and
// those that Tab never reaches; and a fault of the page's own raised while
// hera is heard. And what the cases of the lines that pass over a pane need
// (W7's Task 17): where the controls of a screen stand and what the lines
// read, in one reading; and the freshness line made longer by two segments
// and short again, under one state of the connection.
//
// The three routes stand on the page's whole context, every page of its
// profile, as goOffline's cut does, from the call that makes one until the
// function it gives back is called: a test ends each in a `finally`, since
// the worker's profile outlives the test. A request that one of them answers
// reaches hera in no form. Like every interception here they rest on the
// fixtures' rule that a page of an ordinary spec is controlled by no service
// worker (fixtures.ts, `pageWorker`).
//
// Which of the two answers that refuse is honest for a case is said by what
// the case stages: `refuse` is hera's own word, a body of C0.6's with its
// code, which the page reads as hera's refusal whatever the status
// (`isHerasOwn` of src/core/wire/refusal.ts); `lose` is a proxy's, a status
// of 500 or more over a body that is no such error, which the page reads as
// a call that was lost and may have gone through (`call` of
// src/core/item/answerFlow.ts). A send lost at the proxy is staged by
// `lose`, never by `refuse`.
import type { BrowserContext, Page, Route } from "@playwright/test";
import { expect, LIVE_WAIT_MS } from "../fixtures";
import { ALARM_STORE } from "./alarms";
import { SYNCS, syncNow } from "./appPage";
import { objectOf } from "./digest";
import { alter, setVisibility } from "./page";

// From now on each request of the context of `page` by `method` to a path
// that ends with `pathEnds` is given to `answer`, and a request to such a
// path by another method goes on as if no route stood. The function that is
// given back ends the route.
async function routed(page: Page, method: string, pathEnds: string, answer: (route: Route) => Promise<void>): Promise<() => Promise<void>> {
  const context = page.context();
  const named = (url: URL): boolean => url.pathname.endsWith(pathEnds);
  const taken = async (route: Route): Promise<void> => {
    if (route.request().method() === method) await answer(route);
    else await route.fallback();
  };
  await context.route(named, taken);
  return () => context.unroute(named, taken);
}

// From now on such a request is answered with `status` and hera's own form
// of a refusal (C0.6), `{"error": {"code", "reason", "args": {},
// "retry_after_s"}}`, the last null unless `more` names the seconds, and
// does not reach hera. A body that carries a code is hera's own refusal to
// the page, whatever its status. The function that is given back ends the
// route.
export function refuse(page: Page, method: string, pathEnds: string, status: number, code: string, reason: string, more: { retry_after_s?: number } = {}): Promise<() => Promise<void>> {
  const body = JSON.stringify({ error: { code, reason, args: {}, retry_after_s: more.retry_after_s ?? null } });
  return routed(page, method, pathEnds, (route) => route.fulfill({ status, contentType: "application/json", body }));
}

// What a proxy says for a gateway that it cannot reach: a page of its own, and no error of C0.6's.
const PROXYS_PAGE = "<html><body>Bad Gateway</body></html>";

// From now on such a request is answered with 502, the content type
// `text/html` and the page of a proxy that cannot reach its gateway, and
// does not reach hera. The page reads it as a call that was lost and not as
// a refusal: a status of 500 or more with no code. The function that is
// given back ends the route.
export function lose(page: Page, method: string, pathEnds: string): Promise<() => Promise<void>> {
  return routed(page, method, pathEnds, (route) => route.fulfill({ status: 502, contentType: "text/html", body: PROXYS_PAGE }));
}

// The next such request is held on its way to hera until `release()`, and
// then goes on to hera as the page made it; every request after it goes on
// at once. `asked` resolves when the held request was made. `release()`
// lets it go, where one is held, and ends the route: called before any such
// request was made, it holds none back. hera takes a signature made within
// 60 s of its own clock, so a request is held for seconds.
export async function holdBack(page: Page, method: string, pathEnds: string): Promise<{ asked: Promise<void>; release(): Promise<void> }> {
  let made: () => void = () => undefined, open: () => void = () => undefined;
  const asked = new Promise<void>((resolve) => { made = resolve; });
  const released = new Promise<void>((resolve) => { open = resolve; });
  let held = false;
  let gone: Promise<void> = Promise.resolve();
  const end = await routed(page, method, pathEnds, async (route) => {
    if (held) {
      await route.fallback();
      return;
    }
    held = true;
    made();
    gone = released.then(() => route.continue());
    await gone;
  });
  return {
    asked,
    release: async () => {
      open();
      await gone;
      await end();
    },
  };
}

// The controls that the two surveys read: every one of these that is drawn.
const CONTROLS = 'button, a[href], input, select, textarea, summary, [role="button"], [role="link"], [role="checkbox"], [role="switch"], [role="tab"]';
// How much of a control's own markup names it in a survey's answer.
const SHOWN_CHARS = 120;

// In the page: of the visible elements that `controls` selects, those with
// no name, each as the first `chars` characters of its markup. A control's
// name is the first that is not empty of: the text of what `aria-labelledby`
// names, `aria-label`, the text of its `label`s, its own text, and `title`.
function unnamedIn(asked: { controls: string; chars: number }): string[] {
  const visible = (control: Element): boolean => {
    const box = control.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && getComputedStyle(control).visibility === "visible";
  };
  const textOf = (parts: readonly (Element | null)[]): string => parts.map((part) => part?.textContent ?? "").join(" ").trim();
  const nameOf = (control: Element): string => {
    const labels: unknown = Reflect.get(control, "labels");
    const names = [
      textOf((control.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter((id) => id !== "").map((id) => document.getElementById(id))),
      (control.getAttribute("aria-label") ?? "").trim(),
      labels instanceof NodeList ? textOf(Array.from(labels, (label) => (label instanceof Element ? label : null))) : "",
      (control.textContent ?? "").trim(),
      (control.getAttribute("title") ?? "").trim(),
    ];
    return names.find((name) => name !== "") ?? "";
  };
  return Array.from(document.querySelectorAll(asked.controls)).filter((control) => visible(control) && nameOf(control) === "")
    .map((control) => control.outerHTML.slice(0, asked.chars));
}

// The controls of the page as it stands that have no name: for every visible
// `button`, `a[href]`, `input`, `select`, `textarea`, `summary` and element
// with the role `button`, `link`, `checkbox`, `switch` or `tab`, its name is
// the first that is not empty of `aria-labelledby`'s text, `aria-label`, its
// `label`'s text, its own text and `title`; the first 120 characters of the
// markup of each control with none. A control is visible where it has a box
// and is not hidden by `visibility`: one under a sheet's scrim is.
export function unnamedControls(page: Page): Promise<string[]> {
  return page.evaluate(unnamedIn, { controls: CONTROLS, chars: SHOWN_CHARS });
}

// The name, on a page's window, of what a survey of its Tab stops keeps while the test presses.
const STOPS = "inboxE2eTabStops";
// How many presses a round of the survey is given beyond one for each element of its document (tabStops).
const SPARE_PRESSES = 50;
// What the page keeps: the controls that were drawn when the survey began, and every element that held the focus since, in order.
interface Surveyed { controls: Element[]; held: Element[] }

// In the page: the survey begins. Whatever holds the focus lets it go, and the controls that are drawn now are
// kept. Where `fromTheTop` is asked, the document's selection is then made empty at the body's start, which is
// where Firefox begins its next Tab from once nothing holds the focus (tabStops). How many elements the document
// holds now: a round stops at each of them once at the most.
function beginStops(asked: { name: string; controls: string; fromTheTop: boolean }): number {
  const visible = (control: Element): boolean => {
    const box = control.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && getComputedStyle(control).visibility === "visible";
  };
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  if (asked.fromTheTop) getSelection()?.collapse(document.body, 0);
  const kept: Surveyed = { controls: Array.from(document.querySelectorAll(asked.controls)).filter(visible), held: [] };
  Reflect.set(window, asked.name, kept);
  return document.querySelectorAll("*").length;
}

// In the page, after a press: what holds the focus now is kept. Whether the focus is back at the first stop it came to.
function noteStop(name: string): boolean {
  const kept: Surveyed = Reflect.get(window, name);
  const at = document.activeElement;
  if (at === null || at === document.body || at === document.documentElement) return false;
  if (kept.held[0] === at) return true;
  if (!kept.held.includes(at)) kept.held.push(at);
  return false;
}

// In the page: the survey ends, and nothing of it is left on the window. The stops reached, in order, and the controls missed.
function endStops(asked: { name: string; chars: number }): { reached: string[]; missed: string[] } {
  const kept: Surveyed = Reflect.get(window, asked.name);
  Reflect.deleteProperty(window, asked.name);
  const shown = (element: Element): string => element.outerHTML.slice(0, asked.chars);
  const missed = kept.controls.filter((control) => !kept.held.includes(control) && !control.matches(":disabled") && control.getAttribute("tabindex") !== "-1");
  return { reached: kept.held.map(shown), missed: missed.map(shown) };
}

// The Tab stops of the page as it stands: whatever holds the focus lets it
// go, and Tab is pressed until the focus is back at the first stop it came
// to; so the order begins where the engine begins a page that nothing is
// focused in, and goes once round, however long the round is. `reached` is
// each element that held the focus, in order, and `missed` each visible,
// enabled control of unnamedControls' list that never held it and has no
// `tabindex="-1"`, both by the first 120 characters of their markup.
//
// A round has no number of its own to end at: a list is as long as its day
// (the History of the third project of the whole run of 2026-11-27 drew
// some 280 rows, about 500 stops, and a round cut at 400 presses named its
// last hundred controls as never reached). What ends a round whose focus
// never comes back to its first stop, as one caught among a few controls
// does, is the document itself: a round stops at an element once, so it is
// given as many presses as the document held elements when it began, and
// SPARE_PRESSES more for the stops that are no element of it, the browser's
// own between the document's last and its first. That is far above the
// stops of any screen, whose every control is several elements, and a list
// that reads more of itself while the round goes through it adds its
// elements as it adds its stops. A round that such a guard ended is still
// read: what it never reached is missed.
//
// WebKit on a Mac passes a link over on Tab and reaches one with the Option
// key held (look.spec.ts, `tabTo`): where a round by Tab missed anything, a
// second round is made by Option-Tab, and a control counts as reached that
// either round reached. What neither reaches is out of the keyboard's way: a
// control in a part that is `inert`, and every control behind a modal sheet
// while one is open, so a case surveys a screen with nothing over it. A
// radio button that is not its group's one stop would be named too: the
// client draws none. It is a survey for a project with a keyboard: the
// desktop projects.
//
// Firefox as Playwright drives it never comes round (CC-209): at the
// document's last stop Tab moves the focus nowhere, where a Firefox with a
// window hands it to the browser's own stops and then to the document's
// first (a document of three buttons and nothing else holds the third from
// the third press on, measured 2026-12-18). So a round there reaches what
// stands after the place it began at and nothing before it; and Firefox
// begins a round after the element that last held the focus, though that
// element has let it go. On a screen that gives its heading the focus as it
// opens, the review and every detail, the round therefore began under the
// bar and named the navigation, the freshness line and the way back as
// never reached, each of which Tab does reach. In Firefox alone a round is
// begun at the document's first stop instead: with nothing focused, Firefox
// begins at the selection, and an empty selection at the body's start is the
// document's start. The round then goes once down the whole document by Tab
// and ends at its guard, and what it never held is missed, as in any engine.
// The other engines' rounds are what they were, and place no selection.
export async function tabStops(page: Page): Promise<{ reached: string[]; missed: string[] }> {
  const fromTheTop = page.context().browser()?.browserType().name() === "firefox";
  const round = async (key: string): Promise<{ reached: string[]; missed: string[] }> => {
    const guard = (await page.evaluate(beginStops, { name: STOPS, controls: CONTROLS, fromTheTop })) + SPARE_PRESSES;
    for (let presses = 0; presses < guard; presses += 1) {
      await page.keyboard.press(key);
      if (await page.evaluate(noteStop, STOPS)) break;
    }
    return page.evaluate(endStops, { name: STOPS, chars: SHOWN_CHARS });
  };
  const byTab = await round("Tab");
  if (byTab.missed.length === 0) return byTab;
  const byOption = await round("Alt+Tab");
  return {
    reached: [...byTab.reached, ...byOption.reached.filter((stop) => !byTab.reached.includes(stop))],
    missed: byTab.missed.filter((control) => byOption.missed.includes(control)),
  };
}

// The names, on a page's window, of the mark that armFaults' script leaves
// at each load and of the flag that provokeFault sets; and the store whose
// next write is refused then: `audit`, which the device's checks of a sync
// write (src/core/security/state.ts).
const FAULTS = { armed: "inboxE2eFaultsArmed", due: "inboxE2eFaultDue", store: ALARM_STORE.store } as const;

// Every page of `context` that is loaded from now on can be made to fault
// (provokeFault): at each load, before any script of the page, the write of
// a record to an object store (`IDBObjectStore.prototype.put`) is wrapped,
// so that once the page's flag is set the next write to the store `audit`
// throws, as a store that is full refuses one (`QuotaExceededError`), and
// the flag is taken down: one write is refused, and every other goes on as
// it was. A script of a context runs only at a load and cannot be taken
// away: it is called before the page that is to fault is loaded, in a
// profile of the test's own before `pairIn`, or on the worker's profile
// with a reload after it, where the wrapper then stands at every later load
// and does nothing until a flag is set. No file of the product is changed.
export async function armFaults(context: BrowserContext): Promise<void> {
  await context.addInitScript((names) => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, value: unknown, key?: IDBValidKey): IDBRequest<IDBValidKey> {
      if (this.name === names.store && Reflect.get(window, names.due) === true) {
        Reflect.set(window, names.due, false);
        throw new DOMException("The write was refused by the test.", "QuotaExceededError");
      }
      return key === undefined ? put.call(this, value) : put.call(this, value, key);
    };
    Reflect.set(window, names.armed, true);
  }, FAULTS);
}

// A fault of the page's own, raised while hera is heard: the flag of
// armFaults' wrapper is set, and the page syncs anew (syncNow: it is told
// that it is hidden and then that it is shown, with all that a hidden page
// does). The device's check of that sync's audit page writes to the store
// `audit`, the write is refused, and the check ends there: the page reports
// the fault, `page fault (internal): QuotaExceededError`, to its console as
// an error, which the guard holds until the test takes it out, and its
// freshness line reads `This page stopped on an error. Reload it.` while
// its engine goes on, live, until the page is loaded again. It throws
// `armFaults was not called before this page loaded` where the wrapper is
// absent, with nothing done to the page.
export async function provokeFault(page: Page): Promise<void> {
  const armed = await page.evaluate((names) => {
    if (Reflect.get(window, names.armed) !== true) return false;
    Reflect.set(window, names.due, true);
    return true;
  }, FAULTS);
  if (!armed) throw new Error("armFaults was not called before this page loaded");
  await syncNow(page);
}

// How far an edge of a control may stand from where it stood and still count as not moved, in CSS pixels.
export const STILL_PX = 0.5;

// What stands in the page at one moment, read in one pass in the page, so
// that a line and the controls under it are of the same moment.
export interface Stands {
  // The words of the page's passing notice, empty while it shows none; where its top stands in the window and how tall it is drawn, in CSS pixels.
  notice: string;
  noticeTop: number;
  noticeHeight: number;
  // The words of a failed pairing's line, empty where none stands; where its top stands and how tall it is drawn.
  failed: string;
  failedTop: number;
  failedHeight: number;
  // How tall the freshness line is drawn.
  freshnessHeight: number;
  // Where the top of the pane's scroller stands, the first element that `scroller` names; 0 where none was named.
  scrollerTop: number;
  // The foot band (J95), where the lines that pass stand: where its top stands in the window and how tall it is; 0 where the page draws none.
  bandTop: number;
  bandHeight: number;
  // How wide the window is.
  width: number;
  // Where each element that the selector names stands in the window, as its left, its top, its width and its
  // height, by a name of its own: its test id, with its `data-key` after a colon where it has one, and
  // `#2`, `#3` and so on after a name that an earlier element has.
  boxes: Record<string, number[]>;
}

// In the page: the reading that whatStands gives.
function standsIn(asked: { selector: string; scroller: string | null }): Stands {
  const { selector } = asked;
  const heightOf = (found: Element | null): number => found?.getBoundingClientRect().height ?? 0;
  const topOf = (found: Element | null): number => found?.getBoundingClientRect().top ?? 0;
  const notice = document.querySelector('[data-testid="stream-line"]'), failed = document.querySelector('[data-testid="pair-failed"]');
  const band = document.querySelector('[data-testid="foot-band"]');
  const boxes: Record<string, number[]> = {}, met = new Map<string, number>();
  for (const control of document.querySelectorAll(selector)) {
    const key = control.getAttribute("data-key");
    const base = (control.getAttribute("data-testid") ?? control.tagName.toLowerCase()) + (key === null ? "" : ":" + key);
    const count = (met.get(base) ?? 0) + 1;
    met.set(base, count);
    const at = control.getBoundingClientRect();
    boxes[count === 1 ? base : base + "#" + String(count)] = [at.left, at.top, at.width, at.height];
  }
  return {
    notice: notice?.textContent ?? "", noticeTop: topOf(notice), noticeHeight: heightOf(notice),
    failed: failed?.textContent ?? "", failedTop: topOf(failed), failedHeight: heightOf(failed),
    freshnessHeight: heightOf(document.querySelector('[data-testid="freshness"]')),
    scrollerTop: asked.scroller === null ? 0 : topOf(document.querySelector(asked.scroller)), bandTop: topOf(band), bandHeight: heightOf(band),
    width: window.innerWidth, boxes,
  };
}

// The page as it stands: the passing notice's words, top and height, a
// failed pairing's line's, the freshness line's height, the top of the
// pane's scroller where `scroller` names it, the foot band's top and
// height, the window's width, and the box
// of every element that `selector` names, whether or not its scroller shows
// it. All of it is read in one pass in the page: a case that reads the
// controls while a line stands asserts the line's words in the same reading.
export function whatStands(page: Page, selector: string, scroller: string | null = null): Promise<Stands> {
  return page.evaluate(standsIn, { selector, scroller });
}

// Whether the notice of `stands` lies inside the foot band, to half a CSS
// pixel, and the band is where it stands in `before` and as tall (J95): the
// band's room is there always, and a line that comes takes none of its own.
export function noticeInTheBand(before: Stands, stands: Stands): boolean {
  const inside = stands.noticeTop >= stands.bandTop - STILL_PX && stands.noticeTop + stands.noticeHeight <= stands.bandTop + stands.bandHeight + STILL_PX;
  return inside && stands.bandHeight > 0 && stands.bandTop === before.bandTop && stands.bandHeight === before.bandHeight;
}

// The controls of `stands` that reach outside the window, to its left or
// its right, by more than half a CSS pixel, each as `<name>: <box>`: a pane
// whose parts were laid side by side instead of over one another would hold
// its controls still and off the screen.
export function outsideTheWindow(stands: Stands): string[] {
  return Object.entries(stands.boxes).flatMap(([name, [left = 0, , width = 0]]) => (left < -STILL_PX || left + width > stands.width + STILL_PX ? [name + ": " + String(left) + " " + String(width)] : []));
}

// The controls of `before` that stand elsewhere in `now`, or have another
// size, by more than half a CSS pixel, each as `<name>: <box before> ->
// <box now>`; and each that `now` does not hold, as `<name>: gone`. A
// control that only `now` holds is none of them.
export function movedSince(before: Stands, now: Stands): string[] {
  return Object.entries(before.boxes).flatMap(([name, was]) => {
    const is = now.boxes[name];
    if (is === undefined) return [name + ": gone"];
    return was.every((edge, at) => Math.abs((is[at] ?? Number.NaN) - edge) <= STILL_PX) ? [] : [name + ": " + was.join(" ") + " -> " + is.join(" ")];
  });
}

// whatStands, once the page has come to rest: read every REST_MS until two
// readings in a row are the same, REST_TRIES times at the most. For the
// first reading of a screen whose parts come one after another as hera
// answers.
const REST_MS = 150;
const REST_TRIES = 40;
export async function standsAtRest(page: Page, selector: string, scroller: string | null = null): Promise<Stands> {
  let last = await whatStands(page, selector, scroller);
  for (let tries = 0; tries < REST_TRIES; tries += 1) {
    await page.waitForTimeout(REST_MS);
    const now = await whatStands(page, selector, scroller);
    if (JSON.stringify(now) === JSON.stringify(last)) return now;
    last = now;
  }
  throw new Error("the page did not come to rest in " + String(REST_TRIES * REST_MS) + " ms: " + JSON.stringify(last));
}

// Every opening of a page's stream.
const STREAMS = "**/v1/stream*";
// For how many seconds the scanner is said to have been silent, and the words that the freshness line then begins that segment with (C10.2).
const SILENT_S = 720;
export const SCANNER_SILENT = "Scanner silent " + String(SILENT_S / 60) + " min";

// The freshness line's words, whole: the line's own text, or, where a bar
// holds its dot and one word, on an item's page and a chat's in one column
// (J116), the name it has there, which is the whole line. Where the update's
// control stands beside the line (`Update ready`, a button at the line's
// end since 2026-12-03, in whose favour the line leaves that segment out),
// its words follow the line's after a joint, as the segment's did.
export async function freshnessWords(page: Page): Promise<string> {
  const line = page.getByTestId("freshness"), update = page.getByTestId("freshness-update");
  const words = (await line.getAttribute("aria-label")) ?? (await line.textContent()) ?? "";
  return (await update.count()) === 0 ? words : words + " \u00B7 " + ((await update.textContent()) ?? "");
}

// The freshness line of `page` under one state of the connection, for a case
// that reads what the line's own length does to a pane. A sync's health is
// replaced by the first frame of the stream that follows it, so the stream's
// opening is held unanswered from this call on: the page syncs and does not
// hear its stream, and its line reads `Offline`, with the time of its last
// sync, throughout. A screen that says so of itself, as an item's bar does,
// says it in every reading of the case. The page is told that it is hidden
// and shown again at each step, which has it sync anew.
//
// - `longer()`: from the next sync on, hera's health says the scanner silent
//   and the notifications down, and the line has gained those two segments,
//   which is awaited.
// - `shorter()`: hera's own health again, and the two segments gone.
// - `end()`: the stream is let through again, and the page is live.
//
// The line's words are read whole (`freshnessWords`): on an item's page and
// a chat's in one column the line is its dot and one word in the bar (J116),
// and its words are its name.
export interface FreshnessStage { longer(): Promise<void>; shorter(): Promise<void>; end(): Promise<void> }
export async function unheardFreshness(page: Page): Promise<FreshnessStage> {
  const line = page.getByTestId("freshness");
  const held = (): undefined => undefined;
  let endSyncs: (() => Promise<void>) | null = null;
  const syncedAnew = async (): Promise<void> => {
    await setVisibility(page, "hidden");
    await expect(line).toHaveAttribute("data-state", "hidden");
    await setVisibility(page, "visible");
    await expect.poll(() => freshnessWords(page), { message: "the page syncs, and does not hear its stream", timeout: LIVE_WAIT_MS }).toMatch(/^Offline \u00B7 last synced /);
  };
  const shorter = async (): Promise<void> => {
    if (endSyncs !== null) await endSyncs();
    endSyncs = null;
    await syncedAnew();
    await expect.poll(() => freshnessWords(page), { timeout: LIVE_WAIT_MS }).not.toContain(SCANNER_SILENT);
  };
  await page.route(STREAMS, held);
  await syncedAnew();
  return {
    longer: async () => {
      endSyncs ??= await alter(page, SYNCS, (answer) => {
        const sync = objectOf(answer), health = objectOf(sync["health"]);
        return {
          ...sync,
          health: { ...health, scanner: { ...objectOf(health["scanner"]), silent_s: SILENT_S }, notifier: { state: "down", since: sync["server_time"], sent_today: 0, limit: 0, mode: "normal" } },
        };
      });
      await syncedAnew();
      await expect.poll(() => freshnessWords(page), { timeout: LIVE_WAIT_MS }).toContain(SCANNER_SILENT);
    },
    shorter,
    end: async () => {
      if (endSyncs !== null) await endSyncs();
      endSyncs = null;
      await page.unroute(STREAMS, held);
      await setVisibility(page, "hidden");
      await expect(line).toHaveAttribute("data-state", "hidden");
      await setVisibility(page, "visible");
      await expect(line).toHaveAttribute("data-state", "live", { timeout: LIVE_WAIT_MS });
    },
  };
}
