// The browser's side of core's ports (src/ports.ts): the Web Locks API as a
// LockPort. Node has no lock manager of its own, so each test hands the
// adapter a stand-in that records what it was asked, and calls the callback
// as a browser does: with a lock, or with null for one that is not free. And
// the worker's registration, over a stand-in for the browser's container.
import { describe, expect, it } from "vitest";
import { browserLocks, registerWorker } from "../src/ports";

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
