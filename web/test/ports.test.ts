// The browser's side of core's ports (src/ports.ts): the Web Locks API as a
// LockPort. Node has no lock manager of its own, so each test hands the
// adapter a stand-in that records what it was asked, and calls the callback
// as a browser does: with a lock, or with null for one that is not free. The
// channel between tabs and the clipboard are stood in for the same way. And
// the worker's registration, over a stand-in for the browser's container;
// and what the page hears as John's input, over a stand-in for the document;
// and whether the window is an installed app's, over stand-ins for the
// window and the browser. And the browser's side of updates, of web push and
// of the app badge (the design, 9.3 and 10.2): the page's service worker
// over stand-ins for its registration, its workers and its container, with
// the test's clock for the one wait; push over a stand-in for the window;
// the badge over one for the browser; and what the page hears of its worker.
import { describe, expect, it } from "vitest";
import {
  browserBadge, browserChannel, browserHere, browserLocks, browserPush, browserWorker, copyText, hearWorker, hasKeys, installedWindow, iosBrowser, keepRegistration, listOffset, pointerRests, putListAt, typedText,
  registerWorker, watchEveryInput, watchInput,
} from "../src/ports";
import { TestClock, settle } from "./support/clock";
import { readText } from "./support/node";

// What the adapter asked of the manager, in order.
interface Asked { name: string; options: LockOptions }

// A manager that grants every request, or none, and lets its lock go when the callback's promise settles.
function manager(grants: boolean): { asked: Asked[]; log: string[]; request: LockManager["request"] } {
  const asked: Asked[] = [];
  const log: string[] = [];
  const request = async (name: string, options: LockOptions | LockGrantedCallback<unknown>, callback?: LockGrantedCallback<unknown>): Promise<unknown> => {
    if (typeof options === "function" || callback === undefined) throw new Error("the adapter always passes its options");
    asked.push({ name, options });
    const lock: Lock | null = grants ? { name, mode: options.mode ?? "exclusive" } : null;
    try {
      return await callback(lock);
    } finally {
      log.push("released");
    }
  };
  return { asked, log, request: request as LockManager["request"] };
}

describe("the browser's locks as a port (7.8)", () => {
  it("aRequestGoesToTheBrowsersLocksAndSettlesOnceTheLockIsLetGo", async () => {
    const browser = manager(true);
    const port = browserLocks(browser);
    const result = await port.request("pairing", { mode: "exclusive", ifAvailable: true }, async (granted) => {
      browser.log.push("held " + granted);
      return 7;
    });
    expect(result).toBe(7);
    expect(browser.asked).toEqual([{ name: "pairing", options: { mode: "exclusive", ifAvailable: true } }]);
    // The port's promise settles after the browser's, which is after the lock is free.
    expect(browser.log).toEqual(["held true", "released"]);
    await port.request("front", { mode: "shared" }, async () => undefined);
    expect(browser.asked[1]).toEqual({ name: "front", options: { mode: "shared" } });
    // What the callback rejects with, the request rejects with.
    await expect(port.request("pairing", { mode: "exclusive" }, async () => { throw new Error("the page's own"); })).rejects.toThrow("the page's own");
  });

  it("aLockThatIsNotFreeIsHeldFalse", async () => {
    const port = browserLocks(manager(false));
    expect(await port.request("pairing", { mode: "exclusive", ifAvailable: true }, async (granted) => granted)).toBe(false);
  });

  it("aBrowserWithoutWebLocksGrantsEveryRequestAtOnce", async () => {
    const port = browserLocks(undefined);
    expect(await port.request("pairing", { mode: "exclusive", ifAvailable: true }, async (granted) => granted)).toBe(true);
    // Each tab is then on its own: a second request does not wait for the first.
    let open: () => void = () => {};
    const first = port.request("pairing", { mode: "exclusive" }, () => new Promise<void>((resolve) => { open = resolve; }));
    expect(await port.request("pairing", { mode: "exclusive", ifAvailable: true }, async (granted) => granted)).toBe(true);
    open();
    await first;
  });
});

// A BroadcastChannel that records what it was given to post, and tells its listeners what `say` is given, as a message's event.
function broadcast(): { posted: unknown[]; listening: () => number; say: (data: unknown) => void; channel: Parameters<typeof browserChannel>[0] } {
  const posted: unknown[] = [];
  const listeners = new Set<(event: { data: unknown }) => void>();
  const channel = {
    postMessage: (message: unknown): void => { posted.push(message); },
    addEventListener: (type: string, listener: (event: { data: unknown }) => void): void => { if (type === "message") listeners.add(listener); },
    removeEventListener: (type: string, listener: (event: { data: unknown }) => void): void => { if (type === "message") listeners.delete(listener); },
  };
  return { posted, listening: () => listeners.size, say: (data) => { for (const listener of [...listeners]) listener({ data }); },
    channel: channel as unknown as Parameters<typeof browserChannel>[0] };
}

describe("the browser's channel as a port (7.8)", () => {
  it("whatThePagePostsGoesToTheChannelAndWhatTheOthersPostIsHeard", () => {
    const tab = broadcast();
    const port = browserChannel(tab.channel);
    port.post({ t: "touch", at: 1794090005000 });
    expect(tab.posted).toEqual([{ t: "touch", at: 1794090005000 }]);
    const heard: unknown[] = [], also: unknown[] = [];
    const end = port.subscribe((message) => { heard.push(message); });
    const endAlso = port.subscribe((message) => { also.push(message); });
    tab.say({ t: "touch", at: 1794090015000 });
    tab.say([null, true, 1, "one", { nested: [] }]);
    expect(heard).toEqual([{ t: "touch", at: 1794090015000 }, [null, true, 1, "one", { nested: [] }]]);
    expect(also).toEqual(heard);
    // A subscription ends by itself, and takes its listener off the channel.
    end();
    tab.say("after");
    expect([heard.length, also.length, tab.listening()]).toEqual([2, 3, 1]);
    endAlso();
    expect(tab.listening()).toBe(0);
  });

  // What a tab of another build posts is the browser's copy of any value at all: only JSON is told on.
  it("aMessageThatIsNotJsonIsPassedOver", () => {
    const tab = broadcast();
    const heard: unknown[] = [];
    browserChannel(tab.channel).subscribe((message) => { heard.push(message); });
    for (const stray of [undefined, 10n, () => 1, Symbol("s"), new Date(0), new Map([["t", "touch"]]), new Set([1]), { at: new Date(0) }, [undefined],
      { deep: [{ deeper: new Uint8Array(2) }] }])
      tab.say(stray);
    expect(heard).toEqual([]);
    // A value nested deeper than the stack is read like any other.
    let deep: unknown = "end";
    for (let depth = 0; depth < 20_000; depth += 1) deep = [deep];
    tab.say(deep);
    tab.say(Object.assign(Object.create(null) as object, { t: "touch" }));
    expect(heard).toHaveLength(2);
  });

  // What the port gives where the browser has no BroadcastChannel (W7's Task
  // 15, M32): a post that goes to no one, says nothing and throws nothing,
  // and a subscription whose listener is never called, by a post of the same
  // port among others, and whose end may be called more than once.
  it("aBrowserWithoutBroadcastChannelPostsToNoOneAndHearsNothing", () => {
    const port = browserChannel(null);
    const heard: unknown[] = [];
    const end = port.subscribe((message) => { heard.push(message); });
    expect(typeof end).toBe("function");
    expect(port.post({ t: "touch", at: 1794090005000 })).toBeUndefined();
    expect(port.post([null, true, 1, "one", { nested: [] }])).toBeUndefined();
    expect([end(), end()]).toEqual([undefined, undefined]);
    expect(port.post({ t: "touch", at: 1794090015000 })).toBeUndefined();
    expect(heard).toEqual([]);
  });
});

describe("the clipboard", () => {
  it("copyTextSaysWhetherTheBrowserTookTheText", async () => {
    const written: string[] = [];
    expect(await copyText("qna:2b3b5c56de32", { writeText: async (text) => { written.push(text); } })).toBe(true);
    expect(written).toEqual(["qna:2b3b5c56de32"]);
    // A browser that refuses the write, as without a tap of John's.
    expect(await copyText("qna:2b3b5c56de32", { writeText: () => Promise.reject(new DOMException("Write permission denied.", "NotAllowedError")) })).toBe(false);
    // An origin that is not secure gives the page no clipboard at all.
    expect(await copyText("qna:2b3b5c56de32", undefined)).toBe(false);
  });
});

// A container that records what it was asked, and answers each registration with what `answer` gives.
function container(answer: () => Promise<unknown>): { asked: { url: string; options: { scope: string } }[]; register(url: string, options: { scope: string }): Promise<unknown> } {
  const asked: { url: string; options: { scope: string } }[] = [];
  return { asked, register: (url, options) => { asked.push({ url, options }); return answer(); } };
}

describe("the worker's registration (6.1)", () => {
  it("aWorkerThatRegistersIsAskedOnceForTheWholeOriginAndReportsNothing", async () => {
    const browser = container(async () => ({ scope: "/" }));
    const reported: string[] = [];
    expect(await registerWorker(browser, "/sw.js", (line) => { reported.push(line); })).toBeUndefined();
    expect(browser.asked).toEqual([{ url: "/sw.js", options: { scope: "/" } }]);
    expect(reported).toEqual([]);
  });

  it("aRegistrationThatFailsIsReportedOnceByTheErrorsNameAndNoMore", async () => {
    // What a browser rejects with: an error whose message may hold a URL, which no log is given.
    const browser = container(() => Promise.reject(new DOMException("The script at http://127.0.0.1:8443/sw.js could not be read.", "SecurityError")));
    const reported: string[] = [];
    // The rejection is caught: the promise resolves, and whoever does not await it hears nothing more.
    expect(await registerWorker(browser, "/sw.js", (line) => { reported.push(line); })).toBeUndefined();
    expect(browser.asked).toEqual([{ url: "/sw.js", options: { scope: "/" } }]);
    expect(reported).toEqual(["worker not registered: SecurityError"]);
  });

  it("whateverTheRegistrationFailsWithItsValueIsNeverReported", async () => {
    const failures: readonly (readonly [() => Promise<unknown>, string])[] = [
      [() => Promise.reject(new TypeError("a value of the page's: 239 620")), "worker not registered: TypeError"],
      // What is no error has no name: its kind is reported, and never the value itself.
      [() => Promise.reject("a value of the page's: 239 620"), "worker not registered: string"],
      [() => Promise.reject(undefined), "worker not registered: undefined"],
      // A container that throws where it should reject is caught as well.
      [() => { throw new RangeError("a value of the page's: 239 620"); }, "worker not registered: RangeError"],
    ];
    for (const [answer, line] of failures) {
      const reported: string[] = [];
      await registerWorker(container(answer), "/sw.js", (told) => { reported.push(told); });
      expect(reported, line).toEqual([line]);
    }
  });
});

// John's input (CC-16; the design, section 8): presence's touch, and the
// start of the ten idle minutes. A stand-in for the document keeps what was
// listened for, and fires an event by its type.
describe("what the page hears as John's input (CC-16)", () => {
  function target(): { heard: [string, unknown][]; fire: (type: string) => void; addEventListener: (type: string, listener: () => void, options: unknown) => void } {
    const heard: [string, unknown][] = [];
    const listeners = new Map<string, (() => void)[]>();
    return { heard, fire: (type) => (listeners.get(type) ?? []).forEach((listener) => listener()),
      addEventListener: (type, listener, options) => {
        heard.push([type, options]);
        listeners.set(type, [...(listeners.get(type) ?? []), listener]);
      } };
  }

  // The core review's M15 (ruling Q7): a text that reaches a field without a
  // key, dictated, pasted from a menu, corrected or swipe-typed on a phone,
  // is John's input too. The browser says so by `input`, which it fires for
  // a user's change of a field alone, never for a value the page sets.
  it("aKeyAPointerAndAFieldsChangeOfTextAreEachJohnsInput", () => {
    const doc = target();
    let noted = 0;
    watchInput(doc, () => {
      noted += 1;
    });
    // Each is heard as it is captured, before a screen can stop it, and passively: the listener prevents nothing.
    expect(doc.heard).toEqual([["keydown", { capture: true, passive: true }], ["pointerdown", { capture: true, passive: true }], ["input", { capture: true, passive: true }]]);
    doc.fire("input");
    expect(noted).toBe(1);
    doc.fire("keydown");
    doc.fire("pointerdown");
    expect(noted).toBe(3);
    // Nothing else is: a move of the pointer, a scroll, a key coming up, the focus.
    for (const type of ["pointermove", "scroll", "keyup", "focusin", "change"]) doc.fire(type);
    expect(noted).toBe(3);
    // main.tsx starts it on the document, for the session of the pairing in force, and listens for no input of its own beside it.
    const main = readText("src/main.tsx");
    expect(main).toContain("watchInput(document, () => app.session.get()?.inputNoted());");
    expect(main.match(/inputNoted\(\)/g)).toHaveLength(1);
    expect(main).not.toMatch(/addEventListener\("(keydown|pointerdown|input)"/);
  });

  // John's ruling of 2026-12-03 (src/core/app/unseen.ts): what the page
  // hears of him for its own reload is wider than presence's input, and a
  // pointer that only moves is his too.
  it("everyInputOfHisAPointerThatOnlyMovesAmongThemIsHeard", () => {
    const doc = target();
    let noted = 0;
    watchEveryInput(doc, () => {
      noted += 1;
    });
    const how = { capture: true, passive: true };
    expect(doc.heard).toEqual([["keydown", how], ["pointerdown", how], ["input", how], ["pointermove", how], ["wheel", how], ["touchstart", how]]);
    for (const type of ["keydown", "pointerdown", "input", "pointermove", "wheel", "touchstart"]) doc.fire(type);
    expect(noted).toBe(6);
    // main.tsx starts it on the document, for the app's own record of whether he is at the page.
    expect(readText("src/main.tsx")).toContain("watchEveryInput(document, () => app.touched());");
  });
});

// John's ruling of 2026-12-03: nothing under his pointer changes without
// his own act, so a page reloads by itself for an update only while he
// cannot have a pointer on it (src/core/app/unseen.ts). What the page hears
// of him for that is wider than presence's input: a pointer that only moves
// is his too.
describe("what says John is at the page (2026-12-03)", () => {
  it("aPointerRestsOnThePageOnlyWhereTheDevicesPointerHoversAndAnElementIsUnderIt", () => {
    const asked: string[] = [];
    const win = (matches: boolean): { matchMedia: (query: string) => { matches: boolean } } => ({ matchMedia: (query) => { asked.push(query); return { matches }; } });
    const doc = (under: unknown): { querySelector: (selector: string) => unknown } => ({ querySelector: (selector) => (selector === ":hover" ? under : null) });
    expect(pointerRests(win(true), doc({}))).toBe(true);
    // Any pointer of the device that hovers, so that a tablet's trackpad counts beside its fingers.
    expect(asked).toEqual(["(any-hover: hover) and (any-pointer: fine)"]);
    // A mouse that is outside the page has nothing under it.
    expect(pointerRests(win(true), doc(null))).toBe(false);
    // A phone's finger leaves `:hover` on what it tapped, and is not there: its page has no resting pointer.
    expect(pointerRests(win(false), doc({}))).toBe(false);
    // A window that answers no media query, and a document that cannot be asked, has none.
    expect(pointerRests({}, doc({}))).toBe(false);
    expect(pointerRests(win(true), { querySelector: () => { throw new Error("no selector"); } })).toBe(false);
    // main.tsx hands the app the window's and the document's own answer.
    expect(readText("src/main.tsx")).toContain("pointerRests: () => pointerRests(window, document),");
  });
});

// What a reload keeps and what keeps a tab from one (the design, 9.3; John's
// ruling of 2026-12-03, since which a tab reloads by itself on every route):
// a field of the page that holds text keeps the tab, whichever screen's it
// is; and the list's place goes through the reload in the entry's state.
describe("what a reload of the page's own keeps (9.3; 2026-12-03)", () => {
  // A document whose fields are `fields`, each an object with a value, and what it was asked; and a target whose `input` a test fires at a field.
  const page = (fields: unknown[]): { asked: string[]; querySelectorAll: (selector: string) => Iterable<unknown> } => {
    const asked: string[] = [];
    return { asked, querySelectorAll: (selector) => { asked.push(selector); return fields; } };
  };
  const typing = (): { heard: [string, unknown][]; type: (field: unknown) => void; addEventListener: (type: string, listener: (event: { target: unknown }) => void, options: unknown) => void } => {
    const heard: [string, unknown][] = [], listeners: ((event: { target: unknown }) => void)[] = [];
    return { heard, type: (field) => listeners.forEach((listener) => listener({ target: field })),
      addEventListener: (type, listener, options) => {
        heard.push([type, options]);
        listeners.push(listener);
      } };
  };

  // A field that only shows what the page put there is nothing of his: Settings draws the question of its Why link
  // in a field, and while every field that held text counted, a page with Settings in front never reloaded by itself.
  it("aFieldHeTypedIntoThatHoldsTextIsSomethingToLoseWhicheverFieldItIsAndAFieldThePageFilledIsNot", () => {
    const target = typing(), holds = typedText(target);
    // His typing is heard by `input`, as it is captured, and passively.
    expect(target.heard).toEqual([["input", { capture: true, passive: true }]]);
    const search = { value: "" }, question = { value: "Why does this need me?" };
    const doc = page([search, question]);
    // Nothing typed: the question that Settings drew is the page's own text.
    expect(holds(doc)).toBe(false);
    // The fields that take typed text, and no range, checkbox or choice, which hold a value always.
    expect(doc.asked).toEqual(['textarea, input[type="text"], input[type="search"], input:not([type])']);
    // He types into the search: it holds his text, and holds none again once it is emptied.
    search.value = "sinope"; target.type(search);
    expect(holds(doc)).toBe(true);
    search.value = "";
    expect(holds(doc)).toBe(false);
    search.value = " ";
    expect(holds(doc)).toBe(true);
    // He types into the question: his words, until the field is drawn anew, which is another field.
    search.value = ""; question.value = "Why me?"; target.type(question);
    expect(holds(doc)).toBe(true);
    expect(holds(page([{ value: "Why me?" }]))).toBe(false);
    // A field he typed into that is no longer of the page is none; what is no text is none; nothing typed into no field is none.
    expect(holds(page([]))).toBe(false);
    const odd = { value: 7 as unknown };
    target.type(odd); target.type(null); target.type("field");
    expect(holds(page([odd, null, undefined, "field"]))).toBe(false);
    // A document that cannot be asked is taken to hold some.
    expect(holds({ querySelectorAll: () => { throw new Error("no selector"); } })).toBe(true);
    // main.tsx hears his typing from the page's start, and says it with what the root says of the page, at each asking.
    const main = readText("src/main.tsx");
    expect(main).toContain("const holdsTypedText = typedText(document);");
    expect(main).toContain("screen: () => ({ ...screen.now(), typing: holdsTypedText(document) }),");
    expect(main.indexOf("typedText(document)")).toBeLessThan(main.indexOf("new InboxApp("));
  });

  it("theListsPlaceIsItsScrollersOffsetAndAListAtItsTopHasNone", () => {
    const asked: string[] = [];
    const doc = (scroller: unknown): { querySelector: (selector: string) => unknown } => ({ querySelector: (selector) => { asked.push(selector); return scroller; } });
    expect(listOffset(doc({ scrollTop: 240.4, scrollHeight: 2000, clientHeight: 600 }))).toBe(240);
    expect(asked).toEqual(['[data-testid="list"] > .scroll']);
    expect(listOffset(doc({ scrollTop: 0, scrollHeight: 2000, clientHeight: 600 }))).toBeNull();
    // A page that draws no list, as an item's page in one column, has no place to keep.
    expect(listOffset(doc(null))).toBeNull();
    expect(listOffset(doc({}))).toBeNull();
  });

  it("theListIsPutBackOnceItIsTallEnoughToStandThere", () => {
    const scroller = { scrollTop: 0, scrollHeight: 600, clientHeight: 600 };
    const doc = { querySelector: (): unknown => scroller };
    // Its rows are not drawn yet: nothing is set, and the caller asks again at the page's next change.
    expect([putListAt(doc, 240), scroller.scrollTop]).toEqual([false, 0]);
    scroller.scrollHeight = 839;
    expect([putListAt(doc, 240), scroller.scrollTop]).toEqual([false, 0]);
    scroller.scrollHeight = 840;
    expect([putListAt(doc, 240), scroller.scrollTop]).toEqual([true, 240]);
    // No list on the page: not yet.
    expect(putListAt({ querySelector: () => null }, 240)).toBe(false);
  });

  it("thePagesStartTakesThePlaceOutOfTheEntryAndPutsTheListThereAsItsRowsAreDrawn", () => {
    const main = readText("src/main.tsx");
    // Taken out at once, so that it is this load's alone.
    expect(main).toContain("const listWas = kept.scroll ?? null;");
    expect(main).toContain("if (listWas !== null) replaceWithPath(history, location.pathname, { ...kept, scroll: undefined });");
    // Put back in the turn of the page's own change, which is before the browser paints it; ended by his input and by a time.
    expect(main).toMatch(/const watching = new MutationObserver\(\(\) => \{\n\s+if \(putListAt\(document, listWas\)\) done\(\);\n\s+\}\);/);
    expect(main).toContain("watching.observe(root, { childList: true, subtree: true });");
    expect(main).toContain("watchEveryInput(document, done);");
    expect(main.indexOf("watching.observe(")).toBeLessThan(main.indexOf("render(<App "));
  });
});

describe("an installed app's window (9.1)", () => {
  it("theWindowIsInstalledByItsDisplayModeOrByIosOwnWord", () => {
    const asked: string[] = [];
    const win = (matches: boolean): { matchMedia: (query: string) => { matches: boolean } } => ({ matchMedia: (query) => { asked.push(query); return { matches }; } });
    expect(installedWindow(win(true), {})).toBe(true);
    expect(asked).toEqual(["(display-mode: standalone)"]);
    expect(installedWindow(win(false), {})).toBe(false);
    // A Home Screen app on iOS says so in the browser's own word, whatever the display mode reads.
    expect(installedWindow(win(false), { standalone: true })).toBe(true);
    for (const other of [false, "yes", 1, null, undefined]) expect(installedWindow(win(false), { standalone: other }), String(other)).toBe(false);
    // A window that answers no media query is a tab.
    expect(installedWindow({}, {})).toBe(false);
  });
});

// The lead's word of 2026-12-04: Settings offers the key map and the command palette only where the device has keys to press, and the page says it
// has none only where the browser says so, never on a guess.
describe("a device with keys to press", () => {
  it("hasNoneOnlyWhereTheBrowserSaysThatNothingHoversAndItsPointerIsCoarse", () => {
    const asked: string[] = [];
    const win = (matches: boolean): { matchMedia: (query: string) => { matches: boolean } } => ({ matchMedia: (query) => { asked.push(query); return { matches }; } });
    expect(hasKeys(win(true))).toBe(false);
    expect(asked).toEqual(["(hover: none) and (pointer: coarse)"]);
    expect(hasKeys(win(false))).toBe(true);
    // A window that answers no media query, and one whose query throws, is taken to have them.
    expect(hasKeys({})).toBe(true);
    expect(hasKeys({ matchMedia: () => { throw new Error("no media"); } })).toBe(true);
  });
});

// The bundle a page names to the worker it asks to take over, and another.
const BUNDLE = "a".repeat(64);
const OTHER_BUNDLE = "b".repeat(64);

// A worker of a registration: its state, what it was posted, and its
// listeners for a change of state, which `become` tells.
function swWorker(state: string): { state: string; posted: unknown[]; listening: () => number; become: (next: string) => void;
  postMessage: (message: unknown) => void; addEventListener: (type: string, listener: () => void) => void; removeEventListener: (type: string, listener: () => void) => void } {
  const listeners = new Set<() => void>();
  const worker = {
    state, posted: [] as unknown[], listening: () => listeners.size,
    become: (next: string): void => { worker.state = next; for (const listener of [...listeners]) listener(); },
    postMessage: (message: unknown): void => { worker.posted.push(message); },
    addEventListener: (type: string, listener: () => void): void => { if (type === "statechange") listeners.add(listener); },
    removeEventListener: (type: string, listener: () => void): void => { if (type === "statechange") listeners.delete(listener); },
  };
  return worker;
}
type SwWorker = ReturnType<typeof swWorker>;

// A registration: its three workers, how often it was asked to look for an
// update, and `find`, which makes `worker` the installing one, or leaves
// none installing, and says so as the browser does, by `updatefound`.
function swRegistration(parts: { waiting?: SwWorker; installing?: SwWorker; active?: SwWorker } = {}): { waiting: SwWorker | null; installing: SwWorker | null; active: SwWorker | null; updates: number;
  update: () => Promise<void>; find: (worker: SwWorker | null) => void; addEventListener: (type: string, listener: () => void) => void; removeEventListener: (type: string, listener: () => void) => void } {
  const listeners = new Set<() => void>();
  const registration = {
    waiting: parts.waiting ?? null, installing: parts.installing ?? null, active: parts.active ?? null, updates: 0,
    update: async (): Promise<void> => { registration.updates += 1; },
    find: (worker: SwWorker | null): void => { registration.installing = worker; for (const listener of [...listeners]) listener(); },
    addEventListener: (type: string, listener: () => void): void => { if (type === "updatefound") listeners.add(listener); },
    removeEventListener: (type: string, listener: () => void): void => { if (type === "updatefound") listeners.delete(listener); },
  };
  return registration;
}

// The browser's container of service workers: its listeners by the event's
// type, and `fire`, which tells those of one type. `events` is the container
// as the ports take it.
function swContainer(): { listening: (type: string) => number; fire: (type: string, event?: { data: unknown }) => void; events: Parameters<typeof hearWorker>[1] } {
  const listeners = new Map<string, Set<(event: { data: unknown }) => void>>();
  const events = {
    addEventListener: (type: string, listener: (event: { data: unknown }) => void): void => { listeners.set(type, new Set([...(listeners.get(type) ?? []), listener])); },
    removeEventListener: (type: string, listener: (event: { data: unknown }) => void): void => { listeners.get(type)?.delete(listener); },
  };
  return {
    listening: (type) => listeners.get(type)?.size ?? 0,
    fire: (type, event = { data: undefined }) => { for (const listener of [...(listeners.get(type) ?? [])]) listener(event); },
    events: events as unknown as Parameters<typeof hearWorker>[1],
  };
}

describe("the page's service worker as a port (9.3)", () => {
  // A port over `registration`, resolved, with the clock and the container it was made over.
  async function ported(registration: ReturnType<typeof swRegistration> | null): Promise<{ port: NonNullable<ReturnType<typeof browserWorker>>; clock: TestClock; container: ReturnType<typeof swContainer> }> {
    const clock = new TestClock(), container = swContainer();
    const port = browserWorker(Promise.resolve(registration), clock, container.events);
    if (port === null) throw new Error("a container was handed in");
    await settle();
    return { port, clock, container };
  }

  it("aBrowserWithoutAServiceWorkerHasNoPort", () => {
    expect(browserWorker(Promise.resolve(swRegistration()), new TestClock(), undefined)).toBeNull();
  });

  it("updateIsTheRegistrationsOwnAndNothingWhereNoneWasMade", async () => {
    const registration = swRegistration({ active: swWorker("activated") });
    const { port } = await ported(registration);
    expect(await port.update()).toBeUndefined();
    await port.update();
    expect(registration.updates).toBe(2);
    // A registration that failed is null: there is nothing to ask, and nothing rejects.
    expect(await (await ported(null)).port.update()).toBeUndefined();
    // What the browser rejects a look with is the caller's to drop.
    const failing = swRegistration();
    failing.update = () => Promise.reject(new TypeError("offline"));
    await expect((await ported(failing)).port.update()).rejects.toThrow("offline");
  });

  it("aWorkerWaitsWhereTheRegistrationHoldsOneAsItReadsNow", async () => {
    const registration = swRegistration({ active: swWorker("activated") });
    const clock = new TestClock();
    const port = browserWorker(Promise.resolve(registration), clock, swContainer().events);
    registration.waiting = swWorker("installed");
    // Until the registration is known, none waits.
    expect(port?.waiting()).toBe(false);
    await settle();
    expect(port?.waiting()).toBe(true);
    registration.waiting = null;
    expect(port?.waiting()).toBe(false);
    expect((await ported(null)).port.waiting()).toBe(false);
  });

  it("theWaitingWorkerIsToldToTakeOverAndTheWaitEndsOnceItIsActive", async () => {
    const waiting = swWorker("installed");
    const { port, clock } = await ported(swRegistration({ waiting, active: swWorker("activated") }));
    let over = false;
    const taken = port.activateWaiting(BUNDLE).then(() => { over = true; });
    expect(waiting.posted).toEqual([{ t: "skipWaiting", bundle: BUNDLE }]);
    expect([clock.pending, waiting.listening()]).toEqual([1, 1]);
    waiting.become("activating");
    await settle();
    expect(over).toBe(false);
    waiting.become("activated");
    await taken;
    // Nothing is left behind: neither the timer nor the listener.
    expect([over, clock.pending, waiting.listening()]).toEqual([true, 0, 0]);
  });

  // The fix wave's X7 (m14): a worker that was replaced never becomes
  // active, and says so by its state: the wait ends there, and not at the
  // timer, which is left for a takeover that does not come.
  it("aWaitingWorkerThatTurnsRedundantEndsTheWait", async () => {
    const waiting = swWorker("installed");
    const { port, clock } = await ported(swRegistration({ waiting, active: swWorker("activated") }));
    let over = false;
    const taken = port.activateWaiting(BUNDLE).then(() => { over = true; });
    expect([over, clock.pending, waiting.listening()]).toEqual([false, 1, 1]);
    waiting.become("redundant");
    await taken;
    expect([over, clock.pending, waiting.listening(), clock.now()]).toEqual([true, 0, 0, new TestClock().now()]);
    expect(waiting.posted).toEqual([{ t: "skipWaiting", bundle: BUNDLE }]);
    // And so does one that turns redundant on its way to active.
    const second = swWorker("installed");
    const again = await ported(swRegistration({ waiting: second, active: swWorker("activated") }));
    const takenToo = again.port.activateWaiting(BUNDLE);
    second.become("activating");
    await settle();
    expect(again.clock.pending).toBe(1);
    second.become("redundant");
    await takenToo;
    expect([again.clock.pending, second.listening()]).toEqual([0, 0]);
  });

  it("theWaitForATakeoverEndsAfterFiveSecondsAtTheLatest", async () => {
    const waiting = swWorker("installed");
    const { port, clock } = await ported(swRegistration({ waiting, active: swWorker("activated") }));
    let over = false;
    const taken = port.activateWaiting(BUNDLE).then(() => { over = true; });
    // A worker that is on its way and does not arrive: the wait is the timer's.
    waiting.become("activating");
    await clock.advance(4_999);
    expect([over, clock.pending]).toEqual([false, 1]);
    await clock.advance(1);
    await taken;
    expect([over, clock.pending, waiting.listening()]).toEqual([true, 0, 0]);
    expect(waiting.posted).toEqual([{ t: "skipWaiting", bundle: BUNDLE }]);
  });

  // W7's Task 29: the message names the bundle the page means, as the page
  // gave it, and the worker that waits is posted it whatever bundle it is
  // of: which worker takes over for it is the worker's own to say
  // (onMessage of sw/handlers.ts). One message for one asking.
  it("theTakeoversMessageNamesTheBundleThePageAskedFor", async () => {
    const waiting = swWorker("installed"), active = swWorker("activated");
    const { port, clock } = await ported(swRegistration({ waiting, active }));
    const first = port.activateWaiting(BUNDLE), second = port.activateWaiting(OTHER_BUNDLE);
    expect(waiting.posted).toEqual([{ t: "skipWaiting", bundle: BUNDLE }, { t: "skipWaiting", bundle: OTHER_BUNDLE }]);
    expect(active.posted).toEqual([]);
    // A worker that is not of the bundle named does not take over: each wait is the timer's, and leaves nothing behind.
    expect([clock.pending, waiting.listening()]).toEqual([2, 2]);
    await clock.advance(5_000);
    await Promise.all([first, second]);
    expect([clock.pending, waiting.listening(), waiting.state]).toEqual([0, 0, "installed"]);
  });

  // W7's Task 29: a page whose registration failed has a port, and no
  // worker. Until the registration is known nothing says it failed.
  it("thePageIsRegisteredUntilItsRegistrationIsKnownToHaveFailed", async () => {
    const made = browserWorker(Promise.resolve(swRegistration({ active: swWorker("activated") })), new TestClock(), swContainer().events);
    const none = browserWorker(Promise.resolve(null), new TestClock(), swContainer().events);
    const refused = browserWorker(Promise.reject(new DOMException("refused", "SecurityError")), new TestClock(), swContainer().events);
    let keep: (registration: null) => void = () => undefined;
    const pending = browserWorker(new Promise<null>((resolve) => { keep = resolve; }), new TestClock(), swContainer().events);
    expect([made?.registered(), none?.registered(), refused?.registered(), pending?.registered()]).toEqual([true, true, true, true]);
    await settle();
    expect([made?.registered(), none?.registered(), refused?.registered(), pending?.registered()]).toEqual([true, false, false, true]);
    keep(null);
    await settle();
    expect(pending?.registered()).toBe(false);
    // The first worker of a page installs with none active and none waiting: the page is registered all the same.
    expect((await ported(swRegistration({ installing: swWorker("installing") }))).port.registered()).toBe(true);
  });

  it("withNoWorkerWaitingATakeoverIsOverAtOnceAndNothingIsPosted", async () => {
    const active = swWorker("activated"), installing = swWorker("installing");
    const { port, clock } = await ported(swRegistration({ active, installing }));
    await port.activateWaiting(BUNDLE);
    expect([active.posted, installing.posted, clock.pending]).toEqual([[], [], 0]);
    const none = await ported(null);
    await none.port.activateWaiting(BUNDLE);
    expect(none.clock.pending).toBe(0);
    // Nor before the registration is known.
    const waiting = swWorker("installed"), clockToo = new TestClock();
    await browserWorker(Promise.resolve(swRegistration({ waiting })), clockToo, swContainer().events)?.activateWaiting(BUNDLE);
    expect([waiting.posted, clockToo.pending]).toEqual([[], 0]);
  });

  it("aWorkerTheRegistrationFoundIsToldOnceItHasInstalledWhileAnotherIsActive", async () => {
    const registration = swRegistration({ active: swWorker("activated") });
    const { port } = await ported(registration);
    let told = 0;
    const end = port.onWaiting(() => { told += 1; });
    await settle();
    // None waited at the start.
    expect(told).toBe(0);
    const found = swWorker("installing");
    registration.find(found);
    expect(told).toBe(0);
    found.become("installed");
    expect(told).toBe(1);
    // Its later states are no second moment.
    found.become("activating");
    found.become("activated");
    expect(told).toBe(1);
    // A second worker found is told in its turn, and to every listener.
    let also = 0;
    const endAlso = port.onWaiting(() => { also += 1; });
    await settle();
    const next = swWorker("installing");
    registration.find(next);
    next.become("installed");
    expect([told, also]).toEqual([2, 1]);
    // A worker whose install failed never waits.
    const failed = swWorker("installing");
    registration.find(failed);
    failed.become("redundant");
    expect([told, also]).toEqual([2, 1]);
    // No worker is listened to once its install is over, either way.
    expect([found.listening(), next.listening(), failed.listening()]).toEqual([0, 0, 0]);
    // An ended subscription hears nothing more, and ends by itself.
    end();
    const last = swWorker("installing");
    registration.find(last);
    last.become("installed");
    expect([told, also]).toEqual([2, 2]);
    endAlso();
  });

  it("thePagesFirstWorkerInstallsWithNoneActiveAndIsNoMoment", async () => {
    const first = swWorker("installing");
    const registration = swRegistration({ installing: first });
    const { port } = await ported(registration);
    let told = 0;
    port.onWaiting(() => { told += 1; });
    await settle();
    first.become("installed");
    first.become("activating");
    expect(told).toBe(0);
  });

  // The registration may be known only after the browser said `updatefound`:
  // the worker that installs then is followed all the same, and once.
  it("aWorkerAlreadyInstallingWhenTheRegistrationIsKnownIsFollowedOnce", async () => {
    const installing = swWorker("installing");
    const registration = swRegistration({ installing, active: swWorker("activated") });
    const { port } = await ported(registration);
    let told = 0;
    port.onWaiting(() => { told += 1; });
    await settle();
    registration.find(installing);
    expect(installing.listening()).toBe(1);
    installing.become("installed");
    expect(told).toBe(1);
    // An `updatefound` with no worker installing changes nothing.
    registration.find(null);
    expect(told).toBe(1);
  });

  it("aWorkerThatAlreadyWaitsIsToldOnceAtTheStart", async () => {
    const registration = swRegistration({ waiting: swWorker("installed"), active: swWorker("activated") });
    const clock = new TestClock();
    const port = browserWorker(Promise.resolve(registration), clock, swContainer().events);
    if (port === null) throw new Error("a container was handed in");
    let told = 0, never = 0;
    port.onWaiting(() => { told += 1; });
    // A subscription ended before the registration is known hears nothing.
    port.onWaiting(() => { never += 1; })();
    expect(told).toBe(0);
    await settle();
    expect([told, never]).toEqual([1, 0]);
    await settle();
    expect(told).toBe(1);
    // A listener that comes later is told of the worker that waits, once, and the first is not told again.
    let late = 0;
    port.onWaiting(() => { late += 1; });
    await settle();
    expect([told, late]).toEqual([1, 1]);
    // With none waiting, and with no registration, the start tells nothing.
    for (const other of [swRegistration({ active: swWorker("activated") }), null]) {
      const quiet = await ported(other);
      quiet.port.onWaiting(() => { never += 1; });
      await settle();
    }
    expect(never).toBe(0);
  });

  it("aChangeOfControllerIsTheContainersOwnEvent", async () => {
    const { port, container } = await ported(swRegistration());
    let changed = 0;
    const end = port.onControllerChange(() => { changed += 1; });
    expect(container.listening("controllerchange")).toBe(1);
    container.fire("controllerchange");
    container.fire("message", { data: { t: "open", path: "/stream" } });
    expect(changed).toBe(1);
    end();
    container.fire("controllerchange");
    expect([changed, container.listening("controllerchange")]).toEqual([1, 0]);
  });

  it("aRegistrationThatRejectsIsNoRegistration", async () => {
    const clock = new TestClock();
    const port = browserWorker(Promise.reject(new DOMException("refused", "SecurityError")), clock, swContainer().events);
    if (port === null) throw new Error("a container was handed in");
    let told = 0;
    port.onWaiting(() => { told += 1; });
    await settle();
    expect([port.waiting(), told]).toEqual([false, 0]);
    await port.update();
    await port.activateWaiting(BUNDLE);
  });
});

describe("the worker's registration, kept (9.3)", () => {
  it("theRegistrationTheBrowserMadeIsKeptAndTheContainerRegistersAsBefore", async () => {
    const made = swRegistration(), asked: unknown[] = [];
    const kept = keepRegistration({ register: async (url, options) => { asked.push([url, options]); return made; } });
    let known: unknown = "pending";
    void kept.registration.then((registration) => { known = registration; });
    await settle();
    // Nothing is registered by keeping: the page's start registers, through the container handed back.
    expect([asked, known]).toEqual([[], "pending"]);
    const reported: string[] = [];
    expect(await registerWorker(kept.container, "/sw.js", (line) => { reported.push(line); })).toBeUndefined();
    expect(asked).toEqual([["/sw.js", { scope: "/" }]]);
    expect(await kept.registration).toBe(made);
    expect(reported).toEqual([]);
  });

  it("aRegistrationThatFailsIsKeptAsNoneAndStillReportedOnce", async () => {
    const failures: readonly (() => Promise<never>)[] = [
      () => Promise.reject(new DOMException("The script at http://127.0.0.1:8443/sw.js could not be read.", "SecurityError")),
      // A container that throws where it should reject.
      () => { throw new DOMException("no worker here", "SecurityError"); },
    ];
    for (const register of failures) {
      const kept = keepRegistration({ register });
      const reported: string[] = [];
      await registerWorker(kept.container, "/sw.js", (line) => { reported.push(line); });
      expect(await kept.registration).toBeNull();
      expect(reported).toEqual(["worker not registered: SecurityError"]);
    }
  });

  // Found by the end-to-end run of W5's harness: a browser in which the
  // registration is blocked may answer `register` with nothing where it
  // should reject, as Playwright's `serviceWorkers: "block"` does in both
  // engines (its `register` resolves with undefined). The page then has no
  // registration, and its worker's port must read as it does for one that
  // was refused: nothing waits, nothing is found, and nothing throws.
  it("aRegistrationTheBrowserAnswersWithNothingIsKeptAsNone", async () => {
    for (const nothing of [undefined, null]) {
      const kept = keepRegistration({ register: () => Promise.resolve(nothing) });
      const reported: string[] = [];
      await registerWorker(kept.container, "/sw.js", (line) => { reported.push(line); });
      expect(await kept.registration).toBeNull();
      expect(reported).toEqual([]);
      const port = browserWorker(kept.registration, new TestClock(), swContainer().events);
      if (port === null) throw new Error("a container was handed in");
      let told = 0;
      port.onWaiting(() => { told += 1; });
      await settle();
      expect([port.waiting(), told]).toEqual([false, 0]);
      await port.update();
      await port.activateWaiting(BUNDLE);
    }
  });
});

describe("what the page hears of its worker (10.2)", () => {
  it("eachMessageOfTheWorkerIsHandedOnAsItCameUntilTheListeningEnds", () => {
    const container = swContainer();
    const heard: unknown[] = [];
    const end = hearWorker((data) => { heard.push(data); }, container.events);
    expect(container.listening("message")).toBe(1);
    const open = { t: "open", path: "/item/0123456789abcdef" };
    container.fire("message", { data: open });
    container.fire("message", { data: "anything at all" });
    // No other event of the container is a message.
    container.fire("controllerchange");
    expect(heard).toEqual([open, "anything at all"]);
    expect(heard[0]).toBe(open);
    end();
    container.fire("message", { data: open });
    expect([heard.length, container.listening("message")]).toEqual([2, 0]);
  });

  it("aBrowserWithoutAServiceWorkerHearsNothing", () => {
    hearWorker(() => { throw new Error("nothing is heard"); }, undefined)();
  });
});

// 65 bytes, as a point has, whose base64url is `-_` 43 times and `8`: the two letters that base64url has of its own.
const POINT = Uint8Array.from({ length: 65 }, (_, at) => [0xfb, 0xff, 0xbf][at % 3]!);
const POINT_B64URL = "-_".repeat(43) + "8";
// The 16 bytes of a secret, all ones, and their base64url.
const SECRET = new Uint8Array(16).fill(0xff), SECRET_B64URL = "_".repeat(21) + "w";

// A subscription of the browser's: its address, its two keys and the key it
// was made under, as bytes, and how often it was ended.
interface PushSubscriptionFake { endpoint: string; ended: number; options?: { applicationServerKey: ArrayBuffer | null } | undefined;
  getKey: (name: "p256dh" | "auth") => ArrayBuffer | null; unsubscribe: () => Promise<boolean> }
function pushSubscription(endpoint: string, serverKey: Uint8Array<ArrayBuffer> | null): PushSubscriptionFake {
  const subscription: PushSubscriptionFake = {
    endpoint, ended: 0, options: { applicationServerKey: serverKey === null ? null : serverKey.buffer },
    getKey: (name) => (name === "p256dh" ? POINT : SECRET).buffer,
    unsubscribe: async () => { subscription.ended += 1; return true; },
  };
  return subscription;
}

// The page's kept registration of each window a test made, by the window's
// container of service workers, which stays the same object in a window
// that a test copies with parts taken out.
const registrations = new WeakMap<object, unknown>();

// A window as push reads it: the browser's own words for what it is, a
// registration whose push manager holds `held` and records each
// subscription asked for, the notifications' permission, and the cards the
// registration shows, each counting how often it was closed. The
// registration is ready at once, unless `ready` is `never`: then no worker
// of it becomes active until `state.activate()`, as where the first install
// failed.
function pushWindow(over: { userAgent?: string; platform?: string; maxTouchPoints?: number; standalone?: boolean; displayStandalone?: boolean; permission?: "default" | "granted" | "denied";
  answer?: "default" | "granted" | "denied"; held?: PushSubscriptionFake | null; ready?: "never"; cards?: number } = {}) {
  const state = { held: over.held ?? null, asked: [] as { userVisibleOnly: boolean; applicationServerKey: Uint8Array<ArrayBuffer> }[], prompts: 0, readies: 0,
    cards: Array.from({ length: over.cards ?? 0 }, () => ({ closed: 0, close(): void { this.closed += 1; } })), activate: (): void => undefined };
  const manager = {
    getSubscription: async (): Promise<PushSubscriptionFake | null> => state.held,
    subscribe: async (options: { userVisibleOnly: boolean; applicationServerKey: Uint8Array<ArrayBuffer> }): Promise<PushSubscriptionFake> => {
      state.asked.push(options);
      state.held = pushSubscription("https://web.push.apple.com/QOb4nHHPe7w", options.applicationServerKey);
      return state.held;
    },
  };
  const registration = { ...swRegistration(), pushManager: manager, getNotifications: async () => state.cards };
  const active = over.ready === "never" ? new Promise<{ pushManager: typeof manager }>((resolve) => { state.activate = () => resolve(registration); }) : Promise.resolve(registration);
  const serviceWorker = { get ready(): Promise<{ pushManager: typeof manager }> { state.readies += 1; return active; } };
  registrations.set(serviceWorker, registration);
  const win = {
    navigator: { userAgent: over.userAgent ?? "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15", platform: over.platform ?? "MacIntel",
      maxTouchPoints: over.maxTouchPoints ?? 0, standalone: over.standalone, serviceWorker },
    matchMedia: (query: string): { matches: boolean } => ({ matches: query === "(display-mode: standalone)" && over.displayStandalone === true }),
    PushManager: function PushManager(): void {},
    Notification: { permission: over.permission ?? "default", requestPermission: async (): Promise<"default" | "granted" | "denied"> => { state.prompts += 1; return over.answer ?? "granted"; } },
  };
  return { win, state };
}

// hera's VAPID key as C7.10 serves it: 87 characters, the 65 bytes of a point in base64url.
const SERVER_KEY = "BA" + "-_".repeat(42) + "8";

// What a browser says of itself, and whether it is iOS or iPadOS by the one rule of it (iosBrowser of src/ports.ts; CC-206), which the
// port of web push and the port of the page's own notifications both read: its user agent, its platform, its touch points, and the answer.
  const IOS_AGENTS: readonly (readonly [string, string, number, boolean])[] = [
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1", "iPhone", 5, true],
    ["Mozilla/5.0 (iPod touch; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1", "iPod", 5, true],
    ["Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1", "iPad", 5, true],
    // An iPad that says it is a Mac: its platform is the Mac's, and it has touch points.
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15", "MacIntel", 5, true],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15", "MacIntel", 2, true],
    // A Mac: no touch point, or the one a trackpad may report.
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15", "MacIntel", 0, false],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15", "MacIntel", 1, false],
    // A touch screen that is no Apple device.
    ["Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36", "Linux armv81", 5, false],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36", "Win32", 10, false],
  ];


describe("web push as a port (10.2)", () => {
  type PushWin = Parameters<typeof browserPush>[2];
  type Kept = Parameters<typeof browserPush>[0];

  // The port over `win`, which a test hands whole or with parts taken out,
  // as the page's start makes it: over the registration the page keeps,
  // which is the window's own unless a test hands another, and none in a
  // window without service workers; and over `clock`.
  function pushOf(win: PushWin, kept?: Kept, clock: TestClock = new TestClock()): NonNullable<ReturnType<typeof browserPush>> {
    const container = win?.navigator?.serviceWorker;
    const mine = container === undefined ? null : Promise.resolve((registrations.get(container) ?? null) as Awaited<NonNullable<Kept>>);
    const port = browserPush(kept === undefined ? mine : kept, clock, win);
    if (port === null) throw new Error("a window with a navigator was handed in");
    return port;
  }

  it("whereThereIsNoNavigatorThereIsNoPort", () => {
    // Node has no window: the port's own default is none.
    expect(browserPush(null, new TestClock())).toBeNull();
    expect(browserPush(null, new TestClock(), undefined)).toBeNull();
    expect(browserPush(null, new TestClock(), {})).toBeNull();
  });

  // The fix wave's X8 (m13, m21, m43): where the registration was refused
  // or the first install failed, `ready` never resolves. Nothing of the
  // port waits on it then: the kept registration says there is none.
  it("aRegistrationThatFailedGivesNoSubscriptionAtOnce", async () => {
    const { win, state } = pushWindow({ ready: "never", held: pushSubscription("https://web.push.apple.com/QOb4nHHPe7w", POINT), cards: 1 });
    const none: (() => Kept)[] = [() => Promise.resolve(null), () => Promise.reject(new TypeError("the registration was refused")), () => null];
    for (const kept of none) {
      const clock = new TestClock(), port = pushOf(win, kept(), clock);
      expect(port.supported).toBe(true);
      expect(await port.current()).toBeNull();
      expect(await port.unsubscribe()).toBeUndefined();
      await expect(port.subscribe(SERVER_KEY)).rejects.toThrow("no service worker is registered");
      expect(await port.closeCards()).toBeUndefined();
      expect(clock.pending).toBe(0);
    }
    // None of it after a wait, and nothing was asked of the browser.
    expect([state.readies, state.asked, state.held?.ended, state.cards[0]!.closed]).toEqual([0, [], 0, 0]);
  });

  it("aSubscriptionIsReadFromTheRegistrationWithNoWaitForReady", async () => {
    const held = pushSubscription("https://web.push.apple.com/QOb4nHHPe7w", POINT);
    const { win, state } = pushWindow({ ready: "never", held });
    const clock = new TestClock(), port = pushOf(win, undefined, clock);
    expect(await port.current()).toEqual({ endpoint: "https://web.push.apple.com/QOb4nHHPe7w", p256dh: POINT_B64URL, auth: SECRET_B64URL, serverKey: POINT_B64URL });
    expect(await port.unsubscribe()).toBeUndefined();
    expect([held.ended, state.readies, clock.pending]).toEqual([1, 0, 0]);
    // A registration that is not known yet is waited for, and it alone: the page registers at the end of its start.
    let keep: (made: Awaited<NonNullable<Kept>>) => void = () => undefined;
    const later = pushOf(win, new Promise((resolve) => { keep = resolve; }), clock);
    let read: unknown = "pending";
    void later.current().then((found) => { read = found; });
    await settle();
    expect(read).toBe("pending");
    keep(registrations.get(win.navigator.serviceWorker) as Awaited<NonNullable<Kept>>);
    await settle();
    expect([(read as { endpoint: string }).endpoint, state.readies]).toEqual(["https://web.push.apple.com/QOb4nHHPe7w", 0]);
  });

  it("subscribingWaitsForAnActiveWorkerNoLongerThanTheTakeover", async () => {
    // No worker becomes active: the wait is the timer's, 5 s as a takeover's is, and it leaves nothing behind.
    const never = pushWindow({ ready: "never" });
    const clock = new TestClock(), port = pushOf(never.win, undefined, clock);
    let outcome: unknown = "pending";
    void port.subscribe(SERVER_KEY).then(() => { outcome = "made"; }, (error: unknown) => { outcome = error; });
    await settle();
    expect([outcome, clock.pending, never.state.readies]).toEqual(["pending", 1, 1]);
    await clock.advance(4_999);
    expect(outcome).toBe("pending");
    await clock.advance(1);
    expect(outcome).toBeInstanceOf(Error);
    expect([(outcome as Error).message, clock.pending, never.state.asked]).toEqual(["no service worker became active", 0, []]);
    // A worker that becomes active first: the subscription is made, and the timer is gone.
    const slow = pushWindow({ ready: "never" });
    const clockToo = new TestClock(), portToo = pushOf(slow.win, undefined, clockToo);
    const making = portToo.subscribe(SERVER_KEY);
    await clockToo.advance(4_999);
    slow.state.activate();
    expect((await making).serverKey).toBe(SERVER_KEY);
    expect([clockToo.pending, slow.state.asked.length]).toEqual([0, 1]);
    // A key out of form is refused first, with no wait.
    await expect(portToo.subscribe("not a key!")).rejects.toThrow(RangeError);
    expect([clockToo.pending, slow.state.readies]).toEqual([0, 1]);
  });

  // The fix wave's X8 (m44): the cards the worker has shown are the registration's to list and close.
  it("closingTheCardsClosesEachNotificationOfTheRegistration", async () => {
    const { win, state } = pushWindow({ ready: "never", cards: 2 });
    expect(await pushOf(win).closeCards()).toBeUndefined();
    expect([state.cards.map((card) => card.closed), state.readies]).toEqual([[1, 1], 0]);
    // None to close, a registration that lists none, and a browser without push: nothing, and nothing asked.
    expect(await pushOf(pushWindow().win).closeCards()).toBeUndefined();
    const bare = pushWindow({ cards: 1 });
    expect(await pushOf(bare.win, Promise.resolve(swRegistration())).closeCards()).toBeUndefined();
    expect(await pushOf({ ...bare.win, PushManager: undefined }).closeCards()).toBeUndefined();
    expect(bare.state.cards[0]!.closed).toBe(0);
  });

  it("pushIsSupportedWhereAServiceWorkerAPushManagerAndNotificationsAllExist", () => {
    const { win } = pushWindow();
    expect(pushOf(win).supported).toBe(true);
    expect(pushOf({ ...win, PushManager: undefined }).supported).toBe(false);
    expect(pushOf({ ...win, Notification: undefined }).supported).toBe(false);
    expect(pushOf({ ...win, navigator: { ...win.navigator, serviceWorker: undefined } }).supported).toBe(false);
  });

  it("iosIsAnIPhonesAnIPodsOrAnIPadsAgentOrAMacWithMoreThanOneTouchPoint", () => {
    for (const [userAgent, platform, maxTouchPoints, ios] of IOS_AGENTS) {
      expect(iosBrowser({ userAgent, platform, maxTouchPoints }), platform + " " + maxTouchPoints).toBe(ios);
      expect(pushOf(pushWindow({ userAgent, platform, maxTouchPoints }).win).ios, platform + " " + maxTouchPoints).toBe(ios);
    }
    expect(IOS_AGENTS.filter(([, , , ios]) => ios)).toHaveLength(5);
  });

  it("standaloneIsTheInstalledWindowsWordByItsDisplayModeOrIosOwn", () => {
    expect(pushOf(pushWindow().win).standalone).toBe(false);
    expect(pushOf(pushWindow({ displayStandalone: true }).win).standalone).toBe(true);
    expect(pushOf(pushWindow({ standalone: true }).win).standalone).toBe(true);
    // A window that answers no media query is a tab.
    expect(pushOf({ ...pushWindow().win, matchMedia: undefined }).standalone).toBe(false);
  });

  it("thePermissionAndItsAskingAreTheNotificationsOwn", async () => {
    for (const permission of ["default", "granted", "denied"] as const) expect(pushOf(pushWindow({ permission }).win).permission()).toBe(permission);
    const { win, state } = pushWindow({ answer: "denied" });
    const port = pushOf(win);
    // The permission is read at each asking, as it then stands.
    win.Notification.permission = "granted";
    expect(port.permission()).toBe("granted");
    // The prompt is the browser's, asked in the call itself, with nothing awaited before it: the tap's own (10.2).
    const asked = port.requestPermission();
    expect(state.prompts).toBe(1);
    expect(await asked).toBe("denied");
    // A browser without notifications was asked nothing, and can be asked nothing.
    const none = pushOf({ ...win, Notification: undefined });
    expect([none.permission(), await none.requestPermission()]).toEqual(["default", "default"]);
  });

  it("aSubscriptionIsReadAsItsAddressItsTwoKeysAndTheKeyItWasMadeUnderInBase64Url", async () => {
    const { win } = pushWindow({ held: pushSubscription("https://web.push.apple.com/QOb4nHHPe7w", POINT) });
    expect(await pushOf(win).current()).toEqual({ endpoint: "https://web.push.apple.com/QOb4nHHPe7w", p256dh: POINT_B64URL, auth: SECRET_B64URL, serverKey: POINT_B64URL });
    // A browser that does not say which key a subscription was made under: null, by either way of not saying.
    const unnamed = pushSubscription("https://fcm.googleapis.com/fcm/send/c1", null);
    expect((await pushOf(pushWindow({ held: unnamed }).win).current())?.serverKey).toBeNull();
    expect((await pushOf(pushWindow({ held: { ...unnamed, options: undefined } }).win).current())?.serverKey).toBeNull();
    // A key the browser does not give reads as no bytes, which hera refuses as it refuses any key out of form.
    expect(await pushOf(pushWindow({ held: { ...unnamed, getKey: () => null } }).win).current()).toEqual({ endpoint: "https://fcm.googleapis.com/fcm/send/c1", p256dh: "", auth: "", serverKey: null });
    // No subscription is null.
    expect(await pushOf(pushWindow().win).current()).toBeNull();
  });

  it("subscribingAsksTheReadyRegistrationsPushManagerUnderTheKeys65Bytes", async () => {
    const { win, state } = pushWindow();
    const made = await pushOf(win).subscribe(SERVER_KEY);
    expect([state.asked.length, state.readies]).toEqual([1, 1]);
    expect(Object.keys(state.asked[0]!).sort()).toEqual(["applicationServerKey", "userVisibleOnly"]);
    expect(state.asked[0]!.userVisibleOnly).toBe(true);
    const bytes = state.asked[0]!.applicationServerKey;
    expect([bytes.length, bytes[0], bytes[1], bytes[2], bytes[64]]).toEqual([65, 0x04, 0x0f, 0xbf, 0xff]);
    // What comes back is the new subscription, read as any is: made under the very key that was handed in.
    expect(made).toEqual({ endpoint: "https://web.push.apple.com/QOb4nHHPe7w", p256dh: POINT_B64URL, auth: SECRET_B64URL, serverKey: SERVER_KEY });
    expect(await pushOf(win).current()).toEqual(made);
    // A key that is no base64url is asked of no browser.
    await expect(pushOf(win).subscribe("not a key!")).rejects.toThrow(RangeError);
    expect(state.asked).toHaveLength(1);
  });

  it("unsubscribingEndsTheSubscriptionTheBrowserHoldsAndIsNothingWhereItHoldsNone", async () => {
    const held = pushSubscription("https://web.push.apple.com/QOb4nHHPe7w", null);
    expect(await pushOf(pushWindow({ held }).win).unsubscribe()).toBeUndefined();
    expect(held.ended).toBe(1);
    expect(await pushOf(pushWindow().win).unsubscribe()).toBeUndefined();
  });

  // A browser where push is not supported holds no subscription, and its
  // registration is never waited for: the app ends "the browser's
  // subscription" at a pairing's commit whatever the browser is.
  it("aBrowserWithoutPushHoldsNoSubscriptionAndItsRegistrationIsNeverAskedFor", async () => {
    const { win, state } = pushWindow({ held: pushSubscription("https://web.push.apple.com/QOb4nHHPe7w", null) });
    // The page's registration is never read either: one that never settles holds nothing back.
    const unsettled = new Promise<null>(() => undefined);
    for (const without of [{ ...win, PushManager: undefined }, { ...win, Notification: undefined }, { ...win, navigator: { ...win.navigator, serviceWorker: undefined } }]) {
      const clock = new TestClock(), port = pushOf(without, unsettled, clock);
      expect(await port.current()).toBeNull();
      expect(await port.unsubscribe()).toBeUndefined();
      await expect(port.subscribe(SERVER_KEY)).rejects.toThrow("push is not supported");
      expect(await port.closeCards()).toBeUndefined();
      expect(clock.pending).toBe(0);
    }
    expect([state.readies, state.asked, state.held?.ended]).toEqual([0, [], 0]);
  });
});

describe("the app badge as a port (section 8)", () => {
  // A browser that records each call of the two, and answers each with what `answer` gives.
  function badged(answer: () => Promise<void> = () => Promise.resolve()): { calls: string[]; setAppBadge: (count?: number) => Promise<void>; clearAppBadge: () => Promise<void> } {
    const calls: string[] = [];
    return { calls, setAppBadge: (count) => { calls.push("set " + String(count)); return answer(); }, clearAppBadge: () => { calls.push("clear"); return answer(); } };
  }

  it("aCountAboveNoneIsSetAndNoneClearsTheBadge", () => {
    const browser = badged();
    const badge = browserBadge(browser);
    badge?.set(9);
    badge?.set(0);
    badge?.set(1);
    expect(browser.calls).toEqual(["set 9", "clear", "set 1"]);
  });

  // The two are the browser's own members, and are called as such: a browser refuses them as members of anything else.
  it("eachIsCalledAsTheBrowsersOwnMember", () => {
    const receivers: unknown[] = [];
    const browser = { setAppBadge(this: unknown): Promise<void> { receivers.push(this); return Promise.resolve(); }, clearAppBadge(this: unknown): Promise<void> { receivers.push(this); return Promise.resolve(); } };
    const badge = browserBadge(browser);
    badge?.set(3);
    badge?.set(0);
    expect(receivers).toEqual([browser, browser]);
  });

  it("whatTheBrowserRejectsABadgeWithIsDropped", async () => {
    const browser = badged(() => Promise.reject(new DOMException("not allowed here", "NotAllowedError")));
    const badge = browserBadge(browser);
    badge?.set(9);
    badge?.set(0);
    // Nothing is left unhandled: a rejection that nobody took would fail the run.
    await settle();
    expect(browser.calls).toEqual(["set 9", "clear"]);
  });

  it("aBrowserWithoutAnAppBadgeHasNoPortAndTheTitleCarriesTheCount", () => {
    expect(browserBadge({})).toBeNull();
    expect(browserBadge({ setAppBadge: () => Promise.resolve() })).toBeNull();
    // Node's own navigator has none.
    expect(browserBadge()).toBeNull();
  });
});

// The notifications a loaded page raises by itself (J224; core/notifyHere.ts): the browser's side of them.
describe("the page's own notifications as a port (J224)", () => {
  type Shown = { title: string; options: unknown };
  // A registration that records each notification it is asked to show, and lists `cards`, each counting how often it was closed.
  function registrationOf(cards: { tag?: string; data?: unknown; title?: string; body?: string }[] = []) {
    const shown: Shown[] = [];
    const listed = cards.map((card) => ({ ...card, closed: 0, close(): void { this.closed += 1; } }));
    return { shown, listed, registration: { ...swRegistration(), getNotifications: async () => listed,
      showNotification: async (title: string, options: unknown): Promise<void> => void shown.push({ title, options }) } };
  }
  const notifications = (permission: "default" | "granted" | "denied" = "granted", answer: "default" | "granted" | "denied" = "granted") => {
    const state = { prompts: 0 };
    return { state, Notification: { permission, requestPermission: async (): Promise<"default" | "granted" | "denied"> => { state.prompts += 1; return answer; } } };
  };
  const doc = (visibilityState: string, focused: boolean) => ({ visibilityState, hasFocus: () => focused });
  const CARD = { title: "ares-pipeline", body: "Write the migration?", tag: "2805c8d5d9dfcc11", data: { path: "/item/2805c8d5d9dfcc11", by: "page" as const } };

  it("whereThereIsNoWindowOrNoDocumentThereIsNoPort", () => {
    // Node has neither: the port's own defaults are none.
    expect(browserHere(null)).toBeNull();
    expect(browserHere(null, undefined, doc("visible", true))).toBeNull();
    expect(browserHere(null, {}, undefined)).toBeNull();
  });

  // CC-206 (audit 51, finding 1): the page's own are offered on no iOS or iPadOS, where a page in the background is suspended. The port says
  // which browser it is by the rule web push's port reads, and its model does the rest (core/notifyHere.ts).
  it("iosIsTheOneRuleThatWebPushsPortReadsAndFalseWhereTheWindowHasNoNavigator", async () => {
    const { Notification } = notifications();
    for (const [userAgent, platform, maxTouchPoints, ios] of IOS_AGENTS) {
      const port = browserHere(Promise.resolve(registrationOf().registration), { Notification, navigator: { userAgent, platform, maxTouchPoints } }, doc("visible", true))!;
      await port.known;
      // What it is changes nothing of what the browser has: the registration and the notifications are there on an iPhone too.
      expect([port.ios, port.supported], platform + " " + maxTouchPoints).toEqual([ios, true]);
    }
    expect(browserHere(Promise.resolve(registrationOf().registration), { Notification }, doc("visible", true))!.ios).toBe(false);
  });

  it("itIsSupportedOnlyWithNotificationsAndARegistrationToRaiseThemThrough", async () => {
    const { registration } = registrationOf();
    const { Notification } = notifications();
    // Not before the page's registration is known; from then on, with a registration that can show one.
    const port = browserHere(Promise.resolve(registration), { Notification }, doc("visible", true))!;
    expect(port.supported).toBe(false);
    await port.known;
    expect(port.supported).toBe(true);
    // No notifications: never, and nothing is asked.
    const bare = browserHere(Promise.resolve(registration), {}, doc("visible", true))!;
    await bare.known;
    expect([bare.supported, bare.permission(), await bare.requestPermission()]).toEqual([false, "default", "default"]);
    // No service workers, where the page keeps no registration at all; a registration the browser refused, by a rejection or by nothing; and one
    // that can show no notification.
    const none = [() => null, () => Promise.resolve(null), () => Promise.reject(new TypeError("the registration was refused")), () => Promise.resolve(swRegistration())];
    for (const kept of none) {
      const without = browserHere(kept(), { Notification }, doc("visible", true))!;
      await without.known;
      expect(without.supported).toBe(false);
      await expect(without.show(CARD)).rejects.toThrow("no service worker is registered");
      expect(await without.closeWhere(() => true)).toBeUndefined();
      expect(await without.closeTagged(new Set(["aaaaaaaaaaaaaaaa"]))).toBeUndefined();
    }
  });

  it("thePermissionIsTheNotificationsOwnAndThePromptIsAskedInTheCallItself", async () => {
    const { Notification, state } = notifications("default", "denied");
    const port = browserHere(Promise.resolve(registrationOf().registration), { Notification }, doc("visible", true))!;
    expect([port.permission(), state.prompts]).toEqual(["default", 0]);
    const asked = port.requestPermission();
    expect(state.prompts).toBe(1);
    expect(await asked).toBe("denied");
  });

  it("heIsLookingOnlyWhileTheDocumentIsVisibleAndHasTheFocus", () => {
    const { Notification } = notifications();
    const looking = (visibility: string, focused: boolean): boolean => browserHere(Promise.resolve(registrationOf().registration), { Notification }, doc(visibility, focused))!.looking();
    // A hidden tab; a window behind another, or a browser in the background, which is visible and unfocused; and a tab in front of him.
    expect([looking("hidden", false), looking("hidden", true), looking("visible", false), looking("visible", true), looking("prerender", true)]).toEqual([false, false, false, true, false]);
    // Each is read at the moment it is asked.
    const now = { visibilityState: "visible", focused: true, hasFocus(): boolean { return this.focused; } };
    const port = browserHere(Promise.resolve(registrationOf().registration), { Notification }, now)!;
    expect(port.looking()).toBe(true);
    now.focused = false;
    expect(port.looking()).toBe(false);
  });

  // The model is told at each event that may change whether he looks: the window's focus and blur, and the document's change of visibility.
  it("theModelIsToldAtAFocusABlurAndAChangeOfVisibilityUntilItEndsTheTelling", () => {
    const heard = new Map<string, Set<() => void>>();
    const target = (prefix: string) => ({
      addEventListener: (type: string, listener: () => void): void => void (heard.get(prefix + type) ?? heard.set(prefix + type, new Set()).get(prefix + type)!).add(listener),
      removeEventListener: (type: string, listener: () => void): void => void heard.get(prefix + type)?.delete(listener),
    });
    const fire = (name: string): void => {
      for (const listener of [...heard.get(name) ?? []]) listener();
    };
    const port = browserHere(Promise.resolve(registrationOf().registration), { ...notifications(), ...target("window ") }, { ...doc("visible", true), ...target("document ") })!;
    let told = 0;
    const end = port.watch(() => {
      told += 1;
    });
    expect([...heard.keys()].sort()).toEqual(["document visibilitychange", "window blur", "window focus"]);
    for (const name of ["window focus", "window blur", "document visibilitychange"]) fire(name);
    expect(told).toBe(3);
    end();
    for (const name of ["window focus", "window blur", "document visibilitychange"]) fire(name);
    expect([told, [...heard.values()].map((listeners) => listeners.size)]).toEqual([3, [0, 0, 0]]);
    // A window and a document that hear no events are watched by nothing, and end nothing.
    expect(browserHere(Promise.resolve(registrationOf().registration), notifications(), doc("visible", true))!.watch(() => undefined)()).toBeUndefined();
  });

  it("aCardIsRaisedByTheRegistrationWithItsBodyItsTagAndItsDataAndNothingElse", async () => {
    const { registration, shown } = registrationOf();
    const port = browserHere(Promise.resolve(registration), notifications(), doc("hidden", false))!;
    expect(await port.show(CARD)).toBeUndefined();
    expect(shown).toEqual([{ title: "ares-pipeline", options: { body: "Write the migration?", tag: "2805c8d5d9dfcc11", data: { path: "/item/2805c8d5d9dfcc11", by: "page" } } }]);
    expect(Object.keys(shown[0]!.options as object).sort()).toEqual(["body", "data", "tag"]);
    // A registration that failed, by a rejection or by nothing, raises none and says so; and what the browser rejects the showing with is the caller's.
    for (const kept of [() => Promise.resolve(null), () => Promise.reject(new TypeError("the registration was refused"))])
      await expect(browserHere(kept(), notifications(), doc("hidden", false))!.show(CARD)).rejects.toThrow("no service worker is registered");
    const inactive = { ...registration, showNotification: () => Promise.reject(new TypeError("No active registration available")) };
    await expect(browserHere(Promise.resolve(inactive), notifications(), doc("hidden", false))!.show(CARD)).rejects.toThrow("No active registration available");
  });

  it("onlyWhatThePageRaisedIsClosedAndOnlyUnderTheTagsAsked", async () => {
    const A = "aaaaaaaaaaaaaaaa", B = "bbbbbbbbbbbbbbbb";
    // Two the page raised; a push's card of the first item's tag, and one with no data, one with a mark that is not the page's, and one with no tag.
    const { registration, listed } = registrationOf([{ tag: A, data: { path: "/item/" + A, by: "page" } }, { tag: B, data: { path: "/item/" + B, by: "page" } },
      { tag: A, data: { path: "/item/" + A } }, { tag: A }, { tag: A, data: { path: "/item/" + A, by: "push" } }, { data: { path: "/stream", by: "page" } }, { tag: A, data: "page" },
      { tag: A, data: null }]);
    const port = browserHere(Promise.resolve(registration), notifications(), doc("hidden", false))!;
    await port.closeWhere((tag) => tag === A);
    expect(listed.map((card) => card.closed)).toEqual([1, 0, 0, 0, 0, 0, 0, 0]);
    await port.closeWhere(() => true);
    expect(listed.map((card) => card.closed)).toEqual([2, 1, 0, 0, 0, 0, 0, 0]);
    // A registration that lists none closes none.
    const bare = { ...swRegistration(), showNotification: async (): Promise<void> => undefined };
    expect(await browserHere(Promise.resolve(bare), notifications(), doc("hidden", false))!.closeWhere(() => true)).toBeUndefined();
  });

  // J261 (CC-232's second round): the card of an item that closed well is closed under its tag whoever raised it, a push's card as
  // well as the page's own, and nothing under another tag or none.
  it("whatClosedWellIsClosedUnderItsTagsWhoeverRaisedIt", async () => {
    const A = "aaaaaaaaaaaaaaaa", B = "bbbbbbbbbbbbbbbb", C = "cccccccccccccccc";
    const { registration, listed } = registrationOf([{ tag: A, data: { path: "/item/" + A } }, { tag: A, data: { path: "/item/" + A, by: "page" } },
      { tag: B, data: { path: "/item/" + B } }, { tag: C }, { data: { path: "/stream" } }, { tag: "inbox-unread", data: { path: "/stream" } }]);
    const port = browserHere(Promise.resolve(registration), notifications(), doc("hidden", false))!;
    await port.closeTagged(new Set([A, C]));
    expect(listed.map((card) => card.closed)).toEqual([1, 1, 0, 1, 0, 0]);
    await port.closeTagged(new Set());
    expect(listed.map((card) => card.closed)).toEqual([1, 1, 0, 1, 0, 0]);
    // A registration that lists none closes none.
    const bare = { ...swRegistration(), showNotification: async (): Promise<void> => undefined };
    expect(await browserHere(Promise.resolve(bare), notifications(), doc("hidden", false))!.closeTagged(new Set([A]))).toBeUndefined();
  });

  // The audit of 2026-12-16, finding 3: the model tells a notification of a session's words from one of the two fixed lines, so the
  // port hands it what each says, and nothing where the browser gives its title or its body as no text.
  it("whatClosesIsToldEachNotificationsTagAndWhatItSays", async () => {
    const A = "aaaaaaaaaaaaaaaa", B = "bbbbbbbbbbbbbbbb", page = (tag: string) => ({ path: "/item/" + tag, by: "page" });
    const { registration, listed } = registrationOf([{ tag: A, title: "Agent inbox", body: "Positron item", data: page(A) }, { tag: B, title: "ares-pipeline", body: "Write the migration?", data: page(B) },
      { tag: A, body: "A body and no title", data: page(A) }, { tag: B, title: "A title and no body", data: page(B) }, { tag: A, title: "A push's card", body: "which is asked nothing", data: { path: "/item/" + A } }]);
    const port = browserHere(Promise.resolve(registration), notifications(), doc("hidden", false))!;
    const asked: [string, unknown][] = [];
    await port.closeWhere((tag, says) => {
      asked.push([tag, says]);
      return says !== null && says.body !== "Positron item";
    });
    expect(asked).toEqual([[A, { title: "Agent inbox", body: "Positron item" }], [B, { title: "ares-pipeline", body: "Write the migration?" }], [A, null], [B, null]]);
    expect(listed.map((card) => card.closed)).toEqual([0, 1, 0, 0, 0]);
  });
});

// The wiring, read from the text of the page's start and of its root: what
// each hands to the ports above. What a port does with it is held by the
// cases that run it.
describe("the browser's side of updates, push and the badge: its wiring", () => {
  const main = readText("src/main.tsx"), shell = readText("src/ui/App.tsx");

  it("thePagesStartHandsTheAppTheThreePortsAndTheBrowsersOwnReload", () => {
    // The registration is kept from before the app is made, and the page registers through what keeps it, after the app's start.
    expect(main).toContain('const registering = "serviceWorker" in navigator ? keepRegistration(navigator.serviceWorker) : null;');
    expect(main).toContain("worker: registering === null ? null : browserWorker(registering.registration, { setTimeout: setTimer, clearTimeout: clearTimer }),");
    expect(main).toContain("pushPort: browserPush(registering === null ? null : registering.registration, { setTimeout: setTimer, clearTimeout: clearTimer }),");
    expect(main).toContain("badge: browserBadge(),");
    // And the port of the notifications the page raises by itself (J224), over the same registration.
    expect(main).toContain("herePort: browserHere(registering === null ? null : registering.registration),");
    // The reload is the browser's own, told once, after the list's place was put into the entry's state for the page that comes (2026-12-03).
    expect(main).toMatch(/reload: \(\) => \{\n\s+const offset = listOffset\(document\);\n\s+if \(offset !== null\) replaceWithPath\(history, location\.pathname, \{ \.\.\.cleanHistoryState\(history\.state\), scroll: offset \}\);\n\s+location\.reload\(\);\n\s+\},/);
    expect(main.match(/location\.reload\(/g)).toHaveLength(1);
    expect(main).toContain("void registerWorker(registering.container, policy.scriptUrl() as unknown as string, (line) => console.error(line));");
    expect(main.match(/registerWorker\(/g)).toHaveLength(1);
    const kept = main.indexOf("keepRegistration("), made = main.indexOf("new InboxApp("), started = main.indexOf("await app.start("), registered = main.indexOf("void registerWorker(");
    expect(kept).toBeGreaterThan(-1);
    expect(made).toBeGreaterThan(kept);
    expect(started).toBeGreaterThan(made);
    expect(registered).toBeGreaterThan(started);
    // No port is left as a value that does nothing.
    expect(main).not.toMatch(/(?:worker|pushPort|badge): null,|reload: \(\) => \{\}/);
  });

  // The pre-flight's F2: the page's start writes no history and hears no
  // worker. The root hears it, through the one function of ports.ts, and
  // pushes only what core's check of the message gives.
  it("theRootHearsTheWorkerAndPushesOnlyTheRouteCoreMakesOfAMessage", () => {
    // A card's press is John's return to the page, though its document hears no input of it (W7's Task 53; the whole-branch review's C21): the session is told
    // before the route is taken, and only of a message core's check took, so that the screen the route makes finds no idle spell standing.
    expect(shell).toMatch(/useEffect\(\(\) => hearWorker\(\(data\) => \{\n\s+const told = routeToldByWorker\(data\);\n\s+if \(told === null\) return;\n\s+app\.session\.get\(\)\?\.inputNoted\(\);\n\s+take\(toldStep\(route\.value, told, inFront\.value, entry\.value\), told, \{ v: 1 \}\);\n\s+\}\), \[app\]\);/);
    // The browser's Back and Forward are his return too, told the same way before the route follows them; and the root tells the session of an input nowhere else.
    expect(shell).toContain("const moved = (): void => {\n      app.session.get()?.inputNoted();\n      stand(routeOf(location.pathname), false);\n    };");
    expect(shell.match(/inputNoted\(/g)).toHaveLength(2);
    expect(shell.match(/hearWorker\(/g)).toHaveLength(1);
    expect(shell.match(/routeToldByWorker\(/g)).toHaveLength(1);
    for (const [name, text] of [["main.tsx", main], ["App.tsx", shell]] as const) expect(text, name).not.toMatch(/navigator\.serviceWorker\.(?:addEventListener|onmessage)|"message"/);
    expect(main).not.toMatch(/routeToldByWorker|hearWorker|pushScreen|pushRoute|\.back\(\)/);
  });

  // The look's addendum, 2.2: a theme chosen in another tab is this tab's at
  // once. The session counts each word of another tab that the settings were
  // written (`settingsHeard`); the root has the theme read them again at each.
  it("theThemeIsReadAgainAtEachWordOfAnotherTabThatTheSettingsWereWritten", () => {
    expect(shell).toMatch(/useEffect\(\(\) => session\?\.settingsHeard\.subscribe\(\(\) => void theme\.reload\(\)\.catch\(\(error: unknown\) => session\.fault\(error\)\)\), \[session, theme\]\);/);
    expect(shell.match(/theme\.reload\(\)/g)).toHaveLength(1);
    expect(shell.match(/settingsHeard/g)).toHaveLength(1);
  });
});
