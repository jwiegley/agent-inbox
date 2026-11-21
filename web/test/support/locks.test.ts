// The tests' own lock manager and channel (locks.ts), held to the Web Locks'
// rule and to a BroadcastChannel's before anything is tested over them.
import { describe, expect, it } from "vitest";
import type { JsonValue } from "../../src/core/wire/json";
import { settle } from "./clock";
import { TestChannel, TestLocks, closableTab } from "./locks";

// A promise a test settles when it chooses.
function gate(): { promise: Promise<void>; open: () => void } {
  let open: () => void = () => {};
  const promise = new Promise<void>((resolve) => { open = resolve; });
  return { promise, open };
}

describe("the tests' locks", () => {
  it("sharedHoldersExcludeAnExclusiveOneAndIfAvailableDoesNotWait", async () => {
    const locks = new TestLocks();
    const a = locks.port(), b = locks.port();
    const log: string[] = [];
    const one = gate(), two = gate();
    const first = a.request("front", { mode: "shared" }, async (granted) => { log.push("a " + granted); await one.promise; return "a"; });
    const second = b.request("front", { mode: "shared" }, async (granted) => { log.push("b " + granted); await two.promise; return "b"; });
    await settle();
    expect([log, locks.held("front")]).toEqual([["a true", "b true"], { exclusive: 0, shared: 2 }]);
    // An exclusive request finds the lock held: with ifAvailable it is told so at once, and holds nothing.
    expect(await a.request("front", { mode: "exclusive", ifAvailable: true }, async (granted) => granted)).toBe(false);
    expect(locks.held("front")).toEqual({ exclusive: 0, shared: 2 });
    one.open();
    expect(await first).toBe("a");
    expect(await b.request("front", { mode: "exclusive", ifAvailable: true }, async (granted) => granted)).toBe(false);
    two.open();
    expect(await second).toBe("b");
    // Free: the exclusive request holds it alone, and no shared one beside it.
    const held = gate();
    const alone = a.request("front", { mode: "exclusive", ifAvailable: true }, async (granted) => { log.push("alone " + granted); await held.promise; });
    await settle();
    expect([log[2], locks.held("front")]).toEqual(["alone true", { exclusive: 1, shared: 0 }]);
    expect(await b.request("front", { mode: "shared", ifAvailable: true }, async (granted) => granted)).toBe(false);
    expect(await b.request("front", { mode: "exclusive", ifAvailable: true }, async (granted) => granted)).toBe(false);
    // Another name is another lock.
    expect(await b.request("outbox", { mode: "exclusive", ifAvailable: true }, async (granted) => granted)).toBe(true);
    held.open();
    await alone;
    expect(locks.held("front")).toEqual({ exclusive: 0, shared: 0 });
    // A callback that rejects lets its lock go, and the request rejects with it.
    await expect(a.request("front", { mode: "exclusive" }, async () => { throw new Error("the page's own"); })).rejects.toThrow("the page's own");
    expect(locks.held("front")).toEqual({ exclusive: 0, shared: 0 });
  });

  it("waitingRequestsAreGrantedInTheOrderAsked", async () => {
    const locks = new TestLocks();
    const a = locks.port(), b = locks.port(), c = locks.port();
    const log: string[] = [];
    const gates = [gate(), gate(), gate(), gate()];
    const asks = [
      a.request("outbox", { mode: "exclusive" }, async () => { log.push("a"); await gates[0]!.promise; }),
      b.request("outbox", { mode: "exclusive" }, async () => { log.push("b"); await gates[1]!.promise; }),
      c.request("outbox", { mode: "shared" }, async () => { log.push("c"); await gates[2]!.promise; }),
      a.request("outbox", { mode: "shared" }, async () => { log.push("a again"); await gates[3]!.promise; }),
    ];
    await settle();
    expect([log, locks.held("outbox")]).toEqual([["a"], { exclusive: 1, shared: 0 }]);
    gates[0]!.open();
    await settle();
    // The first that waited, alone: the shared requests behind it wait on.
    expect([log, locks.held("outbox")]).toEqual([["a", "b"], { exclusive: 1, shared: 0 }]);
    // A request that would be free to hold does not overtake those that wait.
    gates[1]!.open();
    await settle();
    expect([log, locks.held("outbox")]).toEqual([["a", "b", "c", "a again"], { exclusive: 0, shared: 2 }]);
    gates[2]!.open();
    gates[3]!.open();
    await Promise.all(asks);
    expect(locks.held("outbox")).toEqual({ exclusive: 0, shared: 0 });
  });

  // The port's contract that the pane's lease rests on (core/ports.ts): a
  // request settles only once the lock it was granted is free again. At the
  // very moment the request's promise settles, in the same turn, nobody
  // holds the lock, and an asking with ifAvailable made there is granted:
  // from the page's own tab and from another, for an exclusive hold and for
  // a shared one, whether the callback's promise resolved or rejected.
  it("aRequestSettlesOnlyOnceItsLockIsFree", async () => {
    for (const mode of ["exclusive", "shared"] as const) {
      for (const fails of [false, true]) {
        const locks = new TestLocks(), own = locks.port(), other = locks.port(), held = gate(), name = mode + " " + String(fails);
        const atSettling: unknown[] = [];
        // What is so at the request's settling, read in the reaction itself: who holds, and what an asking made there is told.
        const settled = (): void => {
          atSettling.push(locks.held("pane"));
          void own.request("pane", { mode: "exclusive", ifAvailable: true }, async (granted) => { atSettling.push("own " + String(granted)); });
        };
        const request = own.request("pane", { mode }, async () => {
          await held.promise;
          if (fails) throw new Error("the page's own");
        });
        void request.then(settled, settled);
        await settle();
        expect([locks.held("pane")[mode], atSettling], name).toEqual([1, []]);
        // While it is held, an asking that does not wait is refused, the tab's own among them.
        expect(await own.request("pane", { mode: "exclusive", ifAvailable: true }, async (granted) => granted), name).toBe(false);
        expect(atSettling, name).toEqual([]);
        held.open();
        await settle();
        expect(atSettling, name).toEqual([{ exclusive: 0, shared: 0 }, "own true"]);
        expect(await other.request("pane", { mode: "exclusive", ifAvailable: true }, async (granted) => granted), name).toBe(true);
      }
    }
    // A request that was granted nothing settles with what its callback gave.
    const locks = new TestLocks(), holder = gate();
    void locks.port().request("pane", { mode: "exclusive" }, () => holder.promise);
    await settle();
    expect(await locks.port().request("pane", { mode: "exclusive", ifAvailable: true }, async (granted) => "told " + String(granted))).toBe("told false");
    holder.open();
  });

  it("aClosedTabLetsGoOfItsLocks", async () => {
    const locks = new TestLocks();
    const tab = closableTab(locks);
    const never = gate();
    const kept = tab.port.request("pairing", { mode: "exclusive", ifAvailable: true }, async (granted) => { await never.promise; return granted; });
    await settle();
    expect(locks.held("pairing")).toEqual({ exclusive: 1, shared: 0 });
    expect(await locks.port().request("pairing", { mode: "exclusive", ifAvailable: true }, async (granted) => granted)).toBe(false);
    // The page goes: its lock is free, though its callback never returned.
    tab.close();
    await kept;
    expect(locks.held("pairing")).toEqual({ exclusive: 0, shared: 0 });
    expect(await locks.port().request("pairing", { mode: "exclusive", ifAvailable: true }, async (granted) => granted)).toBe(true);
  });
});

describe("the tests' channel", () => {
  it("aTabDoesNotHearItself", async () => {
    const channel = new TestChannel();
    const a = channel.port(), b = channel.port(), c = channel.port();
    const heard: [string, JsonValue][] = [];
    a.subscribe((message) => { heard.push(["a", message]); });
    const endB = b.subscribe((message) => { heard.push(["b", message]); });
    c.subscribe((message) => { heard.push(["c", message]); });
    const touch = { t: "touch", at: 1794090005000 };
    a.post(touch);
    // After a microtask, as a browser delivers in a task of its own: nothing is heard within the post.
    expect(heard).toEqual([]);
    await settle();
    expect(heard).toEqual([["b", { t: "touch", at: 1794090005000 }], ["c", { t: "touch", at: 1794090005000 }]]);
    // Each tab hears a copy of its own, as a browser clones what is posted.
    expect([heard[0]?.[1] === touch, heard[1]?.[1] === touch, heard[0]?.[1] === heard[1]?.[1]]).toEqual([false, false, false]);
    // What the poster does to its value after the post reaches nobody.
    b.post(touch);
    touch.at = 0;
    await settle();
    expect(heard.slice(2)).toEqual([["a", { t: "touch", at: 1794090005000 }], ["c", { t: "touch", at: 1794090005000 }]]);
    // A subscription that has ended hears nothing more; its tab still posts.
    endB();
    c.post("to a alone");
    b.post(null);
    await settle();
    expect(heard.slice(4)).toEqual([["a", "to a alone"], ["a", null], ["c", null]]);
    // A second listener of one tab hears what the first hears, and neither their own tab's post.
    const twice: JsonValue[] = [];
    a.subscribe((message) => { twice.push(message); });
    a.post([1]);
    c.post([2]);
    await settle();
    expect([heard.slice(7), twice]).toEqual([[["c", [1]], ["a", [2]]], [[2]]]);
  });
});
