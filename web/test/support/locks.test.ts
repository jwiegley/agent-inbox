// The tests' own lock manager (locks.ts), held to the Web Locks' rule before
// anything is tested over it.
import { describe, expect, it } from "vitest";
import { settle } from "./clock";
import { TestLocks, closableTab } from "./locks";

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
