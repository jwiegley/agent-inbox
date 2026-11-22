// The browser's side of core's ports (src/ports.ts): the Web Locks API as a
// LockPort. Node has no lock manager of its own, so each test hands the
// adapter a stand-in that records what it was asked, and calls the callback
// as a browser does: with a lock, or with null for one that is not free. The
// channel between tabs and the clipboard are stood in for the same way. And
// the worker's registration, over a stand-in for the browser's container;
// and what the page hears as John's input, over a stand-in for the document;
// and whether the window is an installed app's, over stand-ins for the
// window and the browser.
import { describe, expect, it } from "vitest";
import { browserChannel, browserLocks, copyText, installedWindow, registerWorker, watchInput } from "../src/ports";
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

  it("aBrowserWithoutBroadcastChannelPostsToNoOneAndHearsNothing", () => {
    const port = browserChannel(null);
    port.post({ t: "touch", at: 1794090005000 });
    const end = port.subscribe(() => { throw new Error("nothing is heard"); });
    end();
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
