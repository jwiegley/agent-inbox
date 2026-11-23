// Updates (the design, 9.3 and 7.8): a page learns of one from the bundle
// that health names, and reloads by itself only when nothing is to lose, at
// most once for a bundle. The tests under the plan's names are the plan's
// own, of its Task 16; the others are the pre-flight ruling F15's (the wait
// `busy`, the takeover awaited before either reload) and this client's.
import { beforeEach, describe, expect, it } from "vitest";
import { nothingToLose, reloadDrop, UpdateWatch } from "../../../src/core/app/update";
import type { LoseInputs, WorkerPort } from "../../../src/core/app/update";
import { settle } from "../../support/clock";

const OWN = "a".repeat(64);
const NEW = "b".repeat(64);
const LATER = "c".repeat(64);

// The six inputs that lose nothing.
const clean: LoseInputs = { route: "stream", overRoot: false, sheetOpen: false, holdRunning: false, composerHasText: false, outboxEmpty: true };

// The page's side of a service worker, as a test drives it: it counts its
// calls and fires its two listeners on demand. A takeover resolves at once,
// and the worker waits no more after it, unless `held` is set: then it
// resolves only at `letGo()`. While `stays` is set the worker still waits
// once the takeover's wait is over, as one does whose takeover outlasted the
// port's wait.
class FakeWorker implements WorkerPort {
  updates = 0;
  activations = 0;
  waits = false;
  held = false;
  stays = false;
  // What `update()` and `activateWaiting()` reject with; null for none.
  updateFails: Error | null = null;
  activationFails: Error | null = null;
  readonly #waiting = new Set<() => void>();
  readonly #controller = new Set<() => void>();
  #release: (() => void)[] = [];

  update(): Promise<void> {
    this.updates += 1;
    return this.updateFails === null ? Promise.resolve() : Promise.reject(this.updateFails);
  }

  waiting(): boolean {
    return this.waits;
  }

  activateWaiting(): Promise<void> {
    this.activations += 1;
    if (this.activationFails !== null) return Promise.reject(this.activationFails);
    if (!this.held) {
      if (!this.stays) this.waits = false;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.#release.push(() => {
        if (!this.stays) this.waits = false;
        resolve();
      });
    });
  }

  onWaiting(listener: () => void): () => void {
    this.#waiting.add(listener);
    return () => {
      this.#waiting.delete(listener);
    };
  }

  onControllerChange(listener: () => void): () => void {
    this.#controller.add(listener);
    return () => {
      this.#controller.delete(listener);
    };
  }

  // How many listeners each of the two subscriptions holds.
  get listeners(): [number, number] {
    return [this.#waiting.size, this.#controller.size];
  }

  // A new worker reached "installed"; resolves once what the listeners began has run.
  async fireWaiting(): Promise<void> {
    for (const listener of [...this.#waiting]) listener();
    await settle();
  }

  // The controller changed; resolves once what the listeners began has run.
  async fireControllerChange(): Promise<void> {
    for (const listener of [...this.#controller]) listener();
    await settle();
  }

  // Both moments in one turn, as when a worker installs and takes over at
  // once; resolves once what the listeners began has run.
  async fireBoth(): Promise<void> {
    for (const listener of [...this.#waiting, ...this.#controller]) listener();
    await settle();
  }

  // Every takeover that was held resolves.
  async letGo(): Promise<void> {
    const release = this.#release;
    this.#release = [];
    for (const one of release) one();
    await settle();
  }
}

let worker: FakeWorker;
let watch: UpdateWatch;
let lose: LoseInputs;
// What only memory holds, which John's own Reload would drop: a Positron draft, and a personal item's kept letter sheet.
let positron: boolean;
let letter: boolean;
let reloads: number;
let faults: unknown[];
// The record of the bundle the browser reloaded for, and what its read and its write reject with.
let kept: { value: string | null; sets: number; getFails: Error | null; setFails: Error | null };
// How often `loses` was asked, and what it rejects with.
let asked: number;
let losesFails: Error | null;
// The one call of a dep that waits until the test lets it go: `loses` asked
// for the nth time, or the record's read or write; null for none.
type Step = { dep: "loses" | "get" | "set"; nth: number };
let holdAt: Step | null;
let calls: Record<Step["dep"], number>;
let waiting: (() => void)[];

// Resolves at once, unless this call of `dep` is the one that waits.
function passed(dep: Step["dep"]): Promise<void> {
  calls[dep] += 1;
  if (holdAt === null || holdAt.dep !== dep || holdAt.nth !== calls[dep]) return Promise.resolve();
  return new Promise((resolve) => {
    waiting.push(resolve);
  });
}

// The call of a dep that waited goes on; resolves once what it held back has run.
async function pass(): Promise<void> {
  const held = waiting;
  waiting = [];
  for (const one of held) one();
  await settle();
}

function make(port: WorkerPort | null): UpdateWatch {
  return new UpdateWatch({
    ownBundle: OWN,
    worker: port,
    loses: async () => {
      asked += 1;
      await passed("loses");
      if (losesFails !== null) throw losesFails;
      return lose;
    },
    drops: () => reloadDrop({ positron, letter }),
    reload: () => {
      reloads += 1;
    },
    reloadedFor: {
      get: async () => {
        await passed("get");
        if (kept.getFails !== null) throw kept.getFails;
        return kept.value;
      },
      set: async (bundle) => {
        await passed("set");
        if (kept.setFails !== null) throw kept.setFails;
        kept.value = bundle;
        kept.sets += 1;
      },
    },
    onFault: (error) => {
      faults.push(error);
    },
  });
}

beforeEach(() => {
  worker = new FakeWorker();
  lose = clean;
  positron = false;
  letter = false;
  reloads = 0;
  faults = [];
  kept = { value: null, sets: 0, getFails: null, setFails: null };
  asked = 0;
  losesFails = null;
  holdAt = null;
  calls = { loses: 0, get: 0, set: 0 };
  waiting = [];
  watch = make(worker);
});

describe("what a tab has to lose (9.3)", () => {
  it("eachThingToLoseKeepsTheTabFromReloading", () => {          // Review Focus 2
    expect(nothingToLose(clean)).toBe(true);
    for (const one of [{ route: "item" as const }, { route: "settings" as const }, { overRoot: true }, { sheetOpen: true }, { holdRunning: true },
      { composerHasText: true }, { outboxEmpty: false }]) expect(nothingToLose({ ...clean, ...one }), JSON.stringify(one)).toBe(false);
  });

  it("only the stream's root loses nothing, of all the routes", () => {
    for (const route of ["item", "history", "fleet", "health", "settings", "pair"] as const)
      expect(nothingToLose({ ...clean, route }), route).toBe(false);
  });
});

describe("learning of an update (9.3)", () => {
  it("anotherBundleMakesTheUpdateReadyAndAsksTheWorkerOnce", async () => {
    await watch.heard(NEW); await watch.heard(NEW);
    expect(watch.state.get()).toBe("ready"); expect(worker.updates).toBe(1); expect(reloads).toBe(0);
  });

  it("whatIsNoBundleIdChangesNothing", async () => {
    await watch.heard(null); await watch.heard("dev"); await watch.heard("B".repeat(64));
    expect([watch.state.get(), worker.updates, worker.activations, reloads]).toEqual(["current", 0, 0, 0]);
    await watch.heard(NEW);
    await watch.heard(null); await watch.heard("dev"); await watch.heard("B".repeat(64));
    expect([watch.state.get(), worker.updates]).toEqual(["ready", 1]);
  });

  it("aPageOfTheNewBundleLetsTheWaitingWorkerTakeOverAndDoesNotReload", async () => {
    worker.waits = true; await watch.heard(OWN);
    expect([watch.state.get(), worker.activations, reloads]).toEqual(["current", 1, 0]);
    await worker.fireControllerChange(); expect(reloads).toBe(0);
  });

  it("a page of the gateway's bundle with no worker waiting tells none to take over", async () => {
    await watch.heard(OWN); await watch.heard(OWN);
    expect([watch.state.get(), worker.activations, worker.updates, reloads]).toEqual(["current", 0, 0, 0]);
  });

  it("a takeover on its way is asked for once, however often the bundle is heard meanwhile", async () => {
    worker.waits = true; worker.held = true;
    await watch.heard(OWN); await watch.heard(OWN);
    expect(worker.activations).toBe(1);
    await worker.letGo();
    await watch.heard(OWN);
    expect([worker.activations, reloads]).toEqual([1, 0]);
  });

  it("a later bundle again asks the worker again, once", async () => {
    await watch.heard(NEW); await watch.heard(LATER); await watch.heard(LATER);
    expect([watch.state.get(), worker.updates]).toEqual(["ready", 2]);
  });

  it("the gateway's bundle heard after another makes the page current again, and nothing reloads it", async () => {
    await watch.heard(NEW); await watch.heard(OWN);
    expect(watch.state.get()).toBe("current");
    worker.waits = true; await worker.fireWaiting(); await worker.fireControllerChange();
    expect([reloads, asked, kept.value]).toEqual([0, 0, null]);
  });

  // The fix wave's X7 (m33; m16, case 3): the page already runs what hera
  // serves, so a worker of that bundle that comes to wait after the page
  // heard is told to take over, with no reload, where it used to wait until
  // hera was heard again.
  it("aWorkerOfThePagesOwnBundleThatComesToWaitIsToldToTakeOver", async () => {
    // Before anything is heard the page does not know whose worker waits: none is told.
    worker.waits = true; await worker.fireWaiting();
    expect([worker.activations, reloads]).toEqual([0, 0]);
    worker.waits = false;
    await watch.heard(OWN);
    expect(worker.activations).toBe(0);
    worker.waits = true; await worker.fireWaiting();
    expect([watch.state.get(), worker.activations, worker.waits, reloads, asked, kept.value]).toEqual(["current", 1, false, 0, 0, null]);
    // Once another bundle is heard the moment is the tab's own test again, and after the watch's stop it is nothing.
    await watch.heard(NEW); lose = { ...clean, sheetOpen: true };
    worker.waits = true; await worker.fireWaiting();
    expect([worker.activations, reloads]).toEqual([1, 0]);
    await watch.heard(OWN);
    expect(worker.activations).toBe(2);
    watch.stop();
    worker.waits = true; await worker.fireWaiting();
    expect([worker.activations, reloads]).toEqual([2, 0]);
  });

  it("an update the worker could not look for is dropped, and the line still reads ready", async () => {
    worker.updateFails = new Error("offline");
    await watch.heard(NEW); await settle();
    expect([watch.state.get(), worker.updates, faults]).toEqual(["ready", 1, []]);
  });
});

describe("a tab that reloads by itself (9.3, 7.8)", () => {
  it("aTabWithNothingToLoseReloadsWhenTheNewWorkerWaits", async () => {
    await watch.heard(NEW); lose = clean; worker.waits = true; await worker.fireWaiting();
    expect([worker.activations, reloads, kept.value]).toEqual([1, 1, NEW]);
  });

  it("aControllerChangeNeverReloadsATabWithSomethingToLose", async () => {
    await watch.heard(NEW); lose = { ...clean, composerHasText: true };
    await worker.fireWaiting(); await worker.fireControllerChange();
    expect(reloads).toBe(0); expect(watch.state.get()).toBe("ready");
    lose = clean; await worker.fireControllerChange();
    expect(reloads).toBe(1);
  });

  it("each thing to lose, alone, keeps a controller change from reloading the tab", async () => {
    await watch.heard(NEW); worker.waits = true;
    for (const one of [{ route: "item" as const }, { overRoot: true }, { sheetOpen: true }, { holdRunning: true }, { composerHasText: true },
      { outboxEmpty: false }]) {
      lose = { ...clean, ...one };
      await worker.fireWaiting(); await worker.fireControllerChange();
    }
    // Neither the record nor the waiting worker was touched for a tab that stays.
    expect([reloads, kept.value, worker.activations, watch.state.get()]).toEqual([0, null, 0, "ready"]);
  });

  it("aTabReloadsByItselfAtMostOnceForABundle", async () => {
    kept.value = NEW; await watch.heard(NEW); lose = clean; await worker.fireWaiting(); await worker.fireControllerChange();
    expect(reloads).toBe(0); expect(watch.state.get()).toBe("ready");
    await watch.reloadAsked(); expect(reloads).toBe(1);                    // his own Reload still goes
  });

  it("the record of an earlier bundle does not keep the tab from reloading for this one", async () => {
    kept.value = LATER; await watch.heard(NEW); await worker.fireWaiting();
    expect([reloads, kept.value]).toEqual([1, NEW]);
  });

  it("aControllerChangeWhileTheStateIsCurrentReloadsNothing", async () => {
    await worker.fireControllerChange(); await worker.fireWaiting();
    await watch.heard(OWN); await worker.fireControllerChange(); await worker.fireWaiting();
    expect([reloads, asked, kept.value]).toEqual([0, 0, null]);
  });

  // The pre-flight ruling F15: the takeover is awaited before the reload, as
  // it is for John's own, so that the reload loads the new worker's shell.
  // The record is written only once the worker has taken over (the fix wave's X7).
  it("aTabThatReloadsByItselfWaitsForTheWaitingWorkerToTakeOver", async () => {
    await watch.heard(NEW); worker.waits = true; worker.held = true;
    await worker.fireWaiting();
    expect([worker.activations, reloads, kept.value]).toEqual([1, 0, null]);
    await worker.letGo();
    expect([reloads, kept.value]).toEqual([1, NEW]);
  });

  // Review Focus 2: the takeover may take seconds, and John may begin
  // something in them. The fix wave's X7 (m17): the browser's record is not
  // spent by a tab that then stays.
  it("a tab that gains something to lose while the worker takes over does not reload and writes no record", async () => {
    await watch.heard(NEW); worker.waits = true; worker.held = true;
    await worker.fireWaiting();
    lose = { ...clean, composerHasText: true };
    await worker.letGo();
    expect([reloads, watch.state.get(), kept.value, kept.sets]).toEqual([0, "ready", null, 0]);
    // The record being unspent, the controller's change reloads the tab once it has nothing to lose again.
    lose = clean; await worker.fireControllerChange();
    expect([reloads, kept.value]).toEqual([1, NEW]);
  });

  // The fix wave's X7 (m30): what the tab has to lose is asked last, after
  // the record's two waits, in the branch with no worker waiting too, so
  // that only synchronous code stands between the last answer and the
  // reload. The stale-and-lost seat's probe: a hold begun while the record
  // was written.
  it("anAutomaticReloadAsksWhatItHasToLoseAfterItsLastWait", async () => {
    await watch.heard(NEW);
    holdAt = { dep: "set", nth: 1 };
    await worker.fireControllerChange();
    expect([waiting.length, asked, reloads]).toEqual([1, 1, 0]);
    lose = { ...clean, holdRunning: true };
    await pass();
    expect([reloads, asked, watch.state.get()]).toEqual([0, 2, "ready"]);
    // The same where the wait was the record's read.
    watch.stop(); worker = new FakeWorker(); watch = make(worker);
    lose = clean; reloads = 0; asked = 0; kept = { value: null, sets: 0, getFails: null, setFails: null }; calls = { loses: 0, get: 0, set: 0 };
    await watch.heard(NEW);
    holdAt = { dep: "get", nth: 1 };
    await worker.fireControllerChange();
    lose = { ...clean, composerHasText: true };
    await pass();
    expect([reloads, asked]).toEqual([0, 2]);
  });

  // The fix wave's X7 (m14, m31): the port's wait for a takeover ends after
  // 5 s whatever the worker did. A tab does not load a page by itself under
  // a takeover that has not come, and spends no record on it: the
  // controller's change, when the worker does take over, is its next moment.
  it("aTabWhoseWorkerStillWaitsAfterTheTakeoversWaitDoesNotReloadAndWritesNoRecord", async () => {
    await watch.heard(NEW); worker.waits = true; worker.stays = true;
    await worker.fireWaiting();
    expect([worker.activations, worker.waits, reloads, kept.value, kept.sets, watch.state.get()]).toEqual([1, true, 0, null, 0, "ready"]);
    worker.waits = false; await worker.fireControllerChange();
    expect([reloads, kept.value, kept.sets]).toEqual([1, NEW, 1]);
  });

  // The fix wave's X7 (m16, case 1): the worker's look for an update finds
  // nothing newer than a worker that already waits, and no moment would
  // follow it.
  it("aBundleHeardWhileAWorkerAlreadyWaitsIsTestedAtOnce", async () => {
    worker.waits = true;
    await watch.heard(NEW); await settle();
    expect([worker.updates, worker.activations, reloads, kept.value]).toEqual([1, 1, 1, NEW]);
    // A tab with something to lose stays, and the test is not made again at a second hearing of that bundle.
    watch.stop(); worker = new FakeWorker(); watch = make(worker);
    reloads = 0; asked = 0; kept = { value: null, sets: 0, getFails: null, setFails: null };
    worker.waits = true; lose = { ...clean, sheetOpen: true };
    await watch.heard(NEW); await settle();
    lose = clean; await watch.heard(NEW); await settle();
    expect([worker.activations, reloads, asked, kept.value]).toEqual([0, 0, 1, null]);
  });

  it("the two moments at once reload the tab once", async () => {
    await watch.heard(NEW);
    await worker.fireBoth();
    // What it has to lose is asked first and last.
    expect([reloads, kept.sets, asked]).toEqual([1, 1, 2]);
  });

  it("moments that come while the worker takes over reload the tab once", async () => {
    await watch.heard(NEW); worker.waits = true; worker.held = true;
    for (const fire of [() => worker.fireWaiting(), () => worker.fireControllerChange(), () => worker.fireBoth()]) await fire();
    await worker.letGo(); await worker.fireControllerChange();
    expect([reloads, kept.sets, worker.activations]).toEqual([1, 1, 1]);
  });

  it("a record that could not be read or written reloads nothing", async () => {
    const failed = new Error("the store could not be read");
    await watch.heard(NEW);
    kept.getFails = failed; await worker.fireWaiting();
    kept.getFails = null; kept.setFails = failed; await worker.fireControllerChange();
    expect([reloads, worker.activations, watch.state.get(), faults]).toEqual([0, 0, "ready", [failed, failed]]);
    kept.setFails = null; await worker.fireControllerChange();
    expect(reloads).toBe(1);
  });

  it("what the tab has to lose could not be told: it does not reload", async () => {
    losesFails = new Error("the outbox could not be read");
    await watch.heard(NEW); await worker.fireWaiting();
    expect([reloads, kept.value, faults]).toEqual([0, null, [losesFails]]);
  });

  it("a takeover that failed reloads nothing while the worker still waits", async () => {
    worker.activationFails = new Error("no worker");
    await watch.heard(NEW); worker.waits = true; await worker.fireWaiting();
    expect([reloads, kept.value, kept.sets, faults]).toEqual([0, null, 0, [worker.activationFails]]);
    // His own Reload still goes.
    await watch.reloadAsked(); expect(reloads).toBe(1);
  });

  it("the gateway's bundle heard while a tab's test is on its way reloads nothing", async () => {
    await watch.heard(NEW); worker.waits = true; worker.held = true;
    await worker.fireWaiting();
    await watch.heard(OWN);
    await worker.letGo();
    expect([reloads, watch.state.get()]).toEqual([0, "current"]);
  });

  // Review Focus 2: the test waits on the app, the store and the worker in
  // turn, and what happens in any of those waits is not overrun. Each row is
  // the step the test waits at; what ends it there is the watch's stop, the
  // gateway's own bundle heard, or John's own Reload (which reloads once).
  // What the test had not yet done at that step is never done after it: the
  // takeover for the first two, the record's write for the first four (the
  // fix wave's X7: the record is written after the takeover, by the tab that
  // is about to reload).
  it("whatever ends a tab's own test while it waits, at any of its steps, the tab does not reload by itself", async () => {
    const steps: { name: string; at: Step | null; sets: number; activations: number }[] = [
      { name: "what it has to lose", at: { dep: "loses", nth: 1 }, sets: 0, activations: 0 },
      { name: "the record's read", at: { dep: "get", nth: 1 }, sets: 0, activations: 0 },
      { name: "the takeover", at: null, sets: 0, activations: 1 },
      { name: "what it has to lose after the takeover", at: { dep: "loses", nth: 2 }, sets: 0, activations: 1 },
      { name: "the record's write", at: { dep: "set", nth: 1 }, sets: 1, activations: 1 },
      { name: "what it has to lose, asked last", at: { dep: "loses", nth: 3 }, sets: 1, activations: 1 },
    ];
    const ends: { name: string; end: () => Promise<void>; reloads: number; takesOver: boolean }[] = [
      { name: "stop", end: () => Promise.resolve(watch.stop()), reloads: 0, takesOver: false },
      { name: "the gateway's own bundle", end: () => watch.heard(OWN), reloads: 0, takesOver: true },
      { name: "his own Reload", end: async () => {
        void watch.reloadAsked();
        await settle();
      }, reloads: 1, takesOver: true },
    ];
    for (const step of steps)
      for (const how of ends) {
        const label = step.name + ", " + how.name;
        worker = new FakeWorker(); watch = make(worker);
        reloads = 0; asked = 0; kept = { value: null, sets: 0, getFails: null, setFails: null }; calls = { loses: 0, get: 0, set: 0 };
        await watch.heard(NEW); worker.waits = true;
        holdAt = step.at; worker.held = step.at === null;
        await worker.fireWaiting();
        expect([waiting.length, worker.activations], label).toEqual(step.at === null ? [0, 1] : [1, step.activations]);
        await how.end();
        await pass(); await worker.letGo(); await pass();
        // A worker that still waited when the page's own bundle was heard, or John tapped, was told to take over by that.
        const activations = how.takesOver ? 1 : step.activations;
        expect([reloads, kept.sets, worker.activations], label).toEqual([how.reloads, step.sets, activations]);
        watch.stop();
      }
  });

  it("withoutAWorkerTheTestIsMadeOnceWhenTheBundleIsHeard", async () => {
    watch = make(null);
    await watch.heard(NEW); await watch.heard(NEW);
    expect([watch.state.get(), reloads, kept.value, kept.sets, asked]).toEqual(["ready", 1, NEW, 1, 2]);
    // With something to lose it does not, and the test is not made again for that bundle.
    kept.value = null; kept.sets = 0; reloads = 0; asked = 0;
    watch = make(null); lose = { ...clean, outboxEmpty: false };
    await watch.heard(NEW); lose = clean; await watch.heard(NEW);
    expect([watch.state.get(), reloads, kept.value, asked]).toEqual(["ready", 0, null, 1]);
    await watch.reloadAsked(); expect(reloads).toBe(1);
  });

  it("without a worker the gateway's own bundle is current, and nothing is asked", async () => {
    watch = make(null);
    await watch.heard(OWN);
    expect([watch.state.get(), reloads, asked]).toEqual(["current", 0, 0]);
  });
});

describe("John's own Reload (9.3)", () => {
  it("reloadAsksBeforeItDropsAPositronDraft", async () => {
    await watch.heard(NEW); positron = true; await watch.reloadAsked();
    expect([watch.asking.get(), reloads]).toEqual([true, 0]);
    watch.cancel(); expect([watch.asking.get(), reloads]).toEqual([false, 0]);
    await watch.reloadAsked(); await watch.confirm();
    expect(reloads).toBe(1);
  });

  // The fix wave's X6: a personal item's kept letter sheet is in memory
  // alone too, and his Reload asks for it with a line of its own.
  it("reloadAsksBeforeItDropsAReplyBegun", async () => {
    await watch.heard(NEW); letter = true; await watch.reloadAsked();
    expect([watch.asking.get(), watch.asked(), reloads]).toEqual([true, "replyBegun", 0]);
    watch.cancel(); expect([watch.asking.get(), watch.asked(), reloads]).toEqual([false, null, 0]);
    await watch.reloadAsked(); expect(watch.asked()).toBe("replyBegun");
    await watch.confirm();
    expect([watch.asking.get(), watch.asked(), reloads]).toEqual([false, null, 1]);
  });

  it("theQuestionIsThePositronDraftsWhereBothAreHeld", async () => {
    expect([reloadDrop({ positron: false, letter: false }), reloadDrop({ positron: true, letter: false }), reloadDrop({ positron: false, letter: true }),
      reloadDrop({ positron: true, letter: true })]).toEqual([null, "positronDraft", "replyBegun", "positronDraft"]);
    // What is asked is what was held at his tap, whatever is held while the question stands; none is asked before a tap or after the watch's stop.
    expect(watch.asked()).toBe(null);
    positron = true; letter = true; await watch.reloadAsked();
    positron = false;
    expect([watch.asking.get(), watch.asked()]).toEqual([true, "positronDraft"]);
    watch.stop();
    expect([watch.asking.get(), watch.asked(), reloads]).toEqual([false, null, 0]);
  });

  it("reloadWaitsForTheWaitingWorkerToTakeOver", async () => {
    await watch.heard(NEW); worker.waits = true; worker.held = true;
    const going = watch.reloadAsked(); await settle();
    expect([worker.activations, reloads]).toEqual([1, 0]);
    await worker.letGo(); await going;
    expect([worker.activations, reloads]).toEqual([1, 1]);
  });

  it("his Reload goes in any state, and is not counted against the record", async () => {
    await watch.reloadAsked();
    expect([watch.state.get(), reloads, kept.value, kept.sets, asked]).toEqual(["current", 1, null, 0, 0]);
  });

  it("his Reload goes whatever the tab has to lose but what only memory holds", async () => {
    await watch.heard(NEW); lose = { ...clean, route: "item", sheetOpen: true, composerHasText: true, outboxEmpty: false };
    // A kept letter sheet is counted in `composerHasText` for the tab's own reload, and asked for by his.
    letter = true; await watch.reloadAsked();
    expect([watch.asking.get(), watch.asked(), reloads]).toEqual([true, "replyBegun", 0]);
    watch.cancel(); letter = false;
    await watch.reloadAsked();
    expect([watch.asking.get(), watch.asked(), reloads]).toEqual([false, null, 1]);
  });

  // The pre-flight ruling F15: the wait, which the Reload control draws.
  it("the Reload waits from the tap until the page reloads, and a second tap does nothing", async () => {
    await watch.heard(NEW); worker.waits = true; worker.held = true;
    expect(watch.busy.get()).toBe(false);
    const going = watch.reloadAsked();
    expect(watch.busy.get()).toBe(true);
    await watch.reloadAsked(); await settle();
    expect([worker.activations, reloads, watch.busy.get()]).toEqual([1, 0, true]);
    await worker.letGo(); await going;
    expect([worker.activations, reloads, watch.busy.get()]).toEqual([1, 1, false]);
  });

  it("the Reload waits from the confirmation too, and not while John is asked", async () => {
    await watch.heard(NEW); worker.waits = true; worker.held = true; positron = true;
    await watch.reloadAsked();
    expect([watch.asking.get(), watch.busy.get(), worker.activations]).toEqual([true, false, 0]);
    // A tap while he is asked does nothing, also once the draft is gone: the question is his to answer.
    await watch.reloadAsked(); positron = false; await watch.reloadAsked();
    expect([watch.asking.get(), watch.busy.get(), worker.activations, reloads]).toEqual([true, false, 0, 0]);
    const going = watch.confirm();
    expect([watch.asking.get(), watch.busy.get()]).toEqual([false, true]);
    await watch.confirm(); await watch.reloadAsked(); await settle();
    expect([worker.activations, reloads]).toEqual([1, 0]);
    await worker.letGo(); await going;
    expect([reloads, watch.busy.get()]).toEqual([1, false]);
  });

  it("a confirmation nobody was asked for reloads nothing", async () => {
    await watch.confirm();
    watch.cancel();
    expect([reloads, watch.asking.get(), watch.busy.get()]).toEqual([0, false, false]);
  });

  it("a takeover that failed does not keep his Reload from going", async () => {
    worker.activationFails = new Error("no worker");
    await watch.heard(NEW); worker.waits = true; await watch.reloadAsked();
    expect([reloads, watch.busy.get(), faults]).toEqual([1, false, [worker.activationFails]]);
  });

  it("no tab reloads by itself while his Reload is on its way, and the page reloads once", async () => {
    await watch.heard(NEW); worker.waits = true; worker.held = true;
    const going = watch.reloadAsked(); await settle();
    await worker.fireControllerChange();
    expect([reloads, kept.value, asked]).toEqual([0, null, 0]);
    await worker.letGo(); await going;
    expect([reloads, kept.value]).toEqual([1, null]);
  });

  // His takeover changes the controller of this tab too, and the page is on its way out by then.
  it("once the page was told to reload, a moment tells it nothing more and writes no record", async () => {
    await watch.heard(NEW); worker.waits = true;
    await watch.reloadAsked();
    await worker.fireControllerChange(); await worker.fireWaiting();
    expect([reloads, kept.value, asked]).toEqual([1, null, 0]);
  });

  it("his Reload while the tab's own test is on its way reloads the page once", async () => {
    await watch.heard(NEW); worker.waits = true; worker.held = true;
    await worker.fireWaiting();
    const going = watch.reloadAsked(); await settle();
    await worker.letGo(); await going;
    expect([reloads, worker.activations]).toEqual([1, 1]);
  });

  it("without a worker his Reload reloads at once", async () => {
    watch = make(null); lose = { ...clean, sheetOpen: true };
    await watch.heard(NEW); await watch.reloadAsked();
    expect([reloads, watch.busy.get(), kept.value]).toEqual([1, false, null]);
  });
});

describe("the watch's end, and its listeners", () => {
  it("stop ends the two subscriptions", async () => {
    expect(worker.listeners).toEqual([1, 1]);
    await watch.heard(NEW);
    watch.stop();
    expect(worker.listeners).toEqual([0, 0]);
    watch.stop();
    expect(worker.listeners).toEqual([0, 0]);
  });

  it("once stopped nothing is heard, nothing reloads, and no control waits", async () => {
    await watch.heard(NEW); positron = true; await watch.reloadAsked();
    watch.stop();
    expect([watch.asking.get(), watch.busy.get()]).toEqual([false, false]);
    positron = false;
    await watch.heard(OWN); await watch.heard(LATER); await watch.reloadAsked(); await watch.confirm();
    expect([watch.state.get(), worker.updates, reloads, watch.asking.get(), watch.busy.get()]).toEqual(["ready", 1, 0, false, false]);
  });

  it("a reload on its way when the watch stops does not reload", async () => {
    await watch.heard(NEW); worker.waits = true; worker.held = true;
    await worker.fireWaiting();
    const going = watch.reloadAsked(); await settle();
    watch.stop();
    expect(watch.busy.get()).toBe(false);
    await worker.letGo(); await going;
    expect(reloads).toBe(0);
  });

  it("without a worker the watch stops as well", async () => {
    watch = make(null); lose = { ...clean, sheetOpen: true };
    await watch.heard(NEW);
    watch.stop();
    await watch.reloadAsked();
    expect(reloads).toBe(0);
  });

  // The pre-flight's guarded sets: a listener of a cell that throws stops
  // nothing of the watch, and what it threw is handed on.
  it("a listener that throws stops no change of the watch, and is handed to onFault", async () => {
    const thrown = new Error("a listener threw");
    const fail = (): void => {
      throw thrown;
    };
    watch.state.subscribe(fail); watch.asking.subscribe(fail); watch.busy.subscribe(fail);
    await watch.heard(NEW);
    expect([watch.state.get(), worker.updates]).toEqual(["ready", 1]);
    positron = true; await watch.reloadAsked();
    expect(watch.asking.get()).toBe(true);
    await watch.confirm();
    expect([reloads, watch.asking.get(), watch.busy.get()]).toEqual([1, false, false]);
    // state, asking on, asking off, busy on, busy off.
    expect(faults).toEqual([thrown, thrown, thrown, thrown, thrown]);
    positron = true; await watch.reloadAsked();
    watch.stop();
    expect([watch.asking.get(), worker.listeners]).toEqual([false, [0, 0]]);
  });

  it("a watch made without onFault goes on all the same", async () => {
    const bare = new UpdateWatch({ ownBundle: OWN, worker, loses: () => Promise.reject(new Error("unread")), drops: () => null,
      reload: () => {
        reloads += 1;
      },
      reloadedFor: { get: () => Promise.resolve(null), set: () => Promise.resolve() } });
    bare.state.subscribe(() => {
      throw new Error("a listener threw");
    });
    await bare.heard(NEW); await worker.fireWaiting();
    expect([bare.state.get(), reloads]).toEqual(["ready", 0]);
    await bare.reloadAsked();
    expect(reloads).toBe(1);
    bare.stop();
  });
});
