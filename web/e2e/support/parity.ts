// What the cases of the parity pass need of a page beyond the earlier
// helpers (support/page.ts): a call answered in hera's place, by a refusal
// in hera's own form, by a proxy's page for a gateway it cannot reach, or by
// a body of the test's; a call held back on its way to hera and let go; the
// two surveys of the controls a screen draws, those that have no name and
// those that Tab never reaches; and a fault of the page's own raised while
// hera is heard.
//
// The four routes stand on the page's whole context, every page of its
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
import { ALARM_STORE } from "./alarms";
import { syncNow } from "./appPage";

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

// From now on such a request is answered with `status`, the content type
// `text/html` and the page of a proxy that cannot reach its gateway, and
// does not reach hera. The page reads it as a call that was lost and not as
// a refusal: a status of 500 or more with no code. The function that is
// given back ends the route.
export function lose(page: Page, method: string, pathEnds: string, status: number = 502): Promise<() => Promise<void>> {
  return routed(page, method, pathEnds, (route) => route.fulfill({ status, contentType: "text/html", body: PROXYS_PAGE }));
}

// From now on such a request is answered by the test, with `body` as JSON
// under `status`, and does not reach hera: for a read whose answer hera
// served before and cannot be asked for now, as after a page's clock was
// moved past the 60 s of a signature (the plan's decision 12). The function
// that is given back ends the route.
export function answerFrom(page: Page, method: string, pathEnds: string, body: unknown, status: number = 200): Promise<() => Promise<void>> {
  const text = JSON.stringify(body);
  return routed(page, method, pathEnds, (route) => route.fulfill({ status, contentType: "application/json", body: text }));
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
// What the page keeps: the controls that were drawn when the survey began, and every element that held the focus since, in order.
interface Surveyed { controls: Element[]; held: Element[] }

// In the page: the survey begins. Whatever holds the focus lets it go, and the controls that are drawn now are kept.
function beginStops(asked: { name: string; controls: string }): void {
  const visible = (control: Element): boolean => {
    const box = control.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && getComputedStyle(control).visibility === "visible";
  };
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  const kept: Surveyed = { controls: Array.from(document.querySelectorAll(asked.controls)).filter(visible), held: [] };
  Reflect.set(window, asked.name, kept);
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
// to, or `limit` times; so the order begins where the engine begins a page
// that nothing is focused in, and goes once round. `reached` is each element
// that held the focus, in order, and `missed` each visible, enabled control
// of unnamedControls' list that never held it and has no `tabindex="-1"`,
// both by the first 120 characters of their markup.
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
export async function tabStops(page: Page, limit: number = 400): Promise<{ reached: string[]; missed: string[] }> {
  const round = async (key: string): Promise<{ reached: string[]; missed: string[] }> => {
    await page.evaluate(beginStops, { name: STOPS, controls: CONTROLS });
    for (let presses = 0; presses < limit; presses += 1) {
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
// the fault, `sync fault (internal): QuotaExceededError`, to its console as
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
