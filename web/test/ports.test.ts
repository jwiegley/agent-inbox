// The browser's side of core's ports (src/ports.ts): the Web Locks API as a
// LockPort. Node has no lock manager of its own, so each test hands the
// adapter a stand-in that records what it was asked, and calls the callback
// as a browser does: with a lock, or with null for one that is not free.
import { describe, expect, it } from "vitest";
import { browserLocks } from "../src/ports";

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
