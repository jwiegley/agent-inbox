// Updates (the design, 9.3 and 7.8): a page learns of one from the bundle
// that health names, and reloads by itself only when nothing is to lose and
// John cannot have a pointer on it (his ruling of 2026-12-03), at most once
// for a bundle. The tabs of the tests written before that ruling are tabs he
// is away from (`away`), as a hidden tab is. The tests under the plan's names are the plan's
// own, of its Task 16; the others are the pre-flight ruling F15's (the wait
// `busy`, the takeover awaited before either reload) and this client's. W7's
// Task 29 added the page whose registration failed and the takeover that
// names its bundle.
import { beforeEach, describe, expect, it } from "vitest";
import { nothingToLose, reloadDrop, UpdateWatch } from "../../../src/core/app/update";
import type { LoseInputs, WorkerPort } from "../../../src/core/app/update";
import { ItemCopies } from "../../../src/core/item/copies";
import type { Shown } from "../../../src/core/item/copies";
import { ConditionSheet, KeptLetters } from "../../../src/core/item/sheets";
import { decodeItem } from "../../../src/core/wire/item";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { settle } from "../../support/clock";
import { fixture } from "../../support/node";

const OWN = "a".repeat(64);
const NEW = "b".repeat(64);
const LATER = "c".repeat(64);

// A decoded wire sample, and the version of an item a screen has shown.
const sample = (name: string): Item => decodeItem(parseJson(fixture(name)));
const show = (of: Item): Shown<Item> => new ItemCopies().show(of);

// The six inputs that lose nothing.
const clean: LoseInputs = { route: "stream", overRoot: false, sheetOpen: false, holdRunning: false, composerHasText: false, outboxEmpty: true };

// The page's side of a service worker, as a test drives it: it counts its
// calls and fires its two listeners on demand. The worker that waits is of
// the bundle `of`, and takes over only when it is asked by that bundle's
// name, as the worker's own handler has it (onMessage of sw/handlers.ts):
// asked by another it waits on. A takeover resolves at once, and a worker
// that took over waits no more after it, unless `held` is set: then it
// resolves only at `letGo()`. While `stays` is set the worker still waits
// once the takeover's wait is over, as one does whose takeover outlasted the
// port's wait. With `registers` false the page's registration failed.
class FakeWorker implements WorkerPort {
  updates = 0;
  activations = 0;
  // The bundle each takeover named, in the order they were asked for.
  named: string[] = [];
  waits = false;
  // The bundle of the worker that waits: the new one's, unless a test says another.
  of = NEW;
  held = false;
  stays = false;
  registers = true;
  // What `update()` and `activateWaiting()` reject with; null for none.
  updateFails: Error | null = null;
  activationFails: Error | null = null;
  readonly #waiting = new Set<() => void>();
  readonly #controller = new Set<() => void>();
  #release: (() => void)[] = [];

  registered(): boolean {
    return this.registers;
  }

  update(): Promise<void> {
    this.updates += 1;
    return this.updateFails === null ? Promise.resolve() : Promise.reject(this.updateFails);
  }

  waiting(): boolean {
    return this.waits;
  }

  activateWaiting(bundle: string): Promise<void> {
    this.activations += 1;
    this.named.push(bundle);
    if (this.activationFails !== null) return Promise.reject(this.activationFails);
    const over = (): void => {
      if (!this.stays && bundle === this.of) this.waits = false;
    };
    if (!this.held) {
      over();
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.#release.push(() => {
        over();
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
// Whether John cannot have a pointer on the page: it is hidden, or was only just shown. A test says otherwise.
let away: boolean;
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
    unseen: () => away,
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
  away = true;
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
    for (const one of [{ sheetOpen: true }, { holdRunning: true }, { composerHasText: true }, { outboxEmpty: false }])
      expect(nothingToLose({ ...clean, ...one }), JSON.stringify(one)).toBe(false);
  });

  // Until John's ruling of 2026-12-03 only the stream's root with nothing over it lost nothing: a tab reloaded
  // under his eyes then. A reload keeps the route and what stands over its root, and a tab reloads by itself only
  // while he cannot have a pointer on it, so where the page stands keeps no tab.
  it("whereThePageStandsKeepsNoTabFromReloading", () => {
    for (const route of ["stream", "item", "history", "fleet", "health", "settings", "pair"] as const)
      for (const overRoot of [false, true]) expect(nothingToLose({ ...clean, route, overRoot }), route + " " + String(overRoot)).toBe(true);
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
    worker.of = OWN; worker.waits = true; await watch.heard(OWN);
    expect([watch.state.get(), worker.named, worker.waits, reloads]).toEqual(["current", [OWN], false, 0]);
    await worker.fireControllerChange(); expect(reloads).toBe(0);
  });

  it("a page of the gateway's bundle with no worker waiting tells none to take over", async () => {
    await watch.heard(OWN); await watch.heard(OWN);
    expect([watch.state.get(), worker.activations, worker.updates, reloads]).toEqual(["current", 0, 0, 0]);
  });

  it("a takeover on its way is asked for once, however often the bundle is heard meanwhile", async () => {
    worker.of = OWN; worker.waits = true; worker.held = true;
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

  // The fix wave's X7 (4), restored by W7's Task 29 with the bundle named.
  // The page cannot tell whose bundle a worker that waits is of (the
  // residual round's E1), so it asks by the name of the bundle hera named
  // last, and the worker takes over only where that is its own. A worker of
  // the page's own bundle that comes to wait is so taken over at once, with
  // no reload, and does not wait for hera's next word.
  it("aWaitingWorkerOfThePagesOwnBundleIsTakenOverAtOnce", async () => {
    worker.of = OWN;
    // Before hera named any bundle the page asks for none, and the worker waits.
    worker.waits = true; await worker.fireWaiting();
    expect([worker.named, worker.waits, reloads]).toEqual([[], true, 0]);
    // hera names the page's own bundle: the worker that waits is asked by that name, and takes over with no reload.
    await watch.heard(OWN); await settle();
    expect([watch.state.get(), worker.named, worker.waits, reloads, asked, kept.value]).toEqual(["current", [OWN], false, 0, 0, null]);
    // A worker of that bundle that comes to wait afterwards is taken over at its coming, with nothing heard between.
    worker.waits = true; await worker.fireWaiting();
    expect([watch.state.get(), worker.named, worker.waits, reloads, asked, kept.value]).toEqual(["current", [OWN, OWN], false, 0, 0, null]);
    // The controller's change that follows is no reload of a page that is current.
    await worker.fireControllerChange();
    expect([reloads, asked]).toEqual([0, 0]);
    // After the watch's stop a worker's coming is nothing.
    watch.stop();
    worker.waits = true; await worker.fireWaiting();
    expect([worker.named, worker.waits, reloads, asked]).toEqual([[OWN, OWN], true, 0, 0]);
  });

  // The re-reviewers' probe (E1). Every page has heard its own bundle after
  // its first sync. hera then serves another, and that bundle's worker comes
  // to wait before this page hears of it: another window's look found it, or
  // the browser's own. The page asks by its own bundle's name, which is all
  // it has heard, and that worker is not of it: it waits until the tab's own
  // test, or John's Reload, names the bundle it is of.
  it("aNewerBundlesWorkerIsNeverTakenOverWithoutItsTest", async () => {
    await watch.heard(OWN);
    lose = { ...clean, composerHasText: true };
    worker.waits = true; await worker.fireWaiting();
    expect([watch.state.get(), worker.named, worker.waits, reloads, asked]).toEqual(["current", [OWN], true, 0, 0]);
    // hera names the page's own bundle once more, and the worker waits on.
    await watch.heard(OWN);
    expect([worker.named, worker.waits, reloads, asked]).toEqual([[OWN, OWN], true, 0, 0]);
    // The new bundle is heard by a tab with something to lose: its test asks what that is, and names no bundle to the worker.
    await watch.heard(NEW); await settle();
    expect([watch.state.get(), asked, worker.named, worker.waits, reloads, kept.value]).toEqual(["ready", 1, [OWN, OWN], true, 0, null]);
    await worker.fireWaiting(); await worker.fireControllerChange();
    expect([asked, worker.named, worker.waits, reloads, kept.value]).toEqual([3, [OWN, OWN], true, 0, null]);
    // With nothing to lose the tab's test names the bundle heard, and only then is the worker taken over, and the tab reloaded.
    lose = clean; await worker.fireControllerChange();
    expect([worker.named, worker.waits, reloads, kept.value, kept.sets]).toEqual([[OWN, OWN, NEW], false, 1, NEW, 1]);
  });

  it("aNewBundlesWorkerThatWaitsBeforeItsBundleIsHeardIsTakenOverOnlyByACleanTabsOwnReload", async () => {
    await watch.heard(OWN);
    worker.waits = true; await worker.fireWaiting();
    // The moment asks by the page's own bundle's name, which the new bundle's worker does not take, and reloads nothing while the state is `current`.
    expect([watch.state.get(), worker.named, worker.waits, reloads, kept.value]).toEqual(["current", [OWN], true, 0, null]);
    // The new bundle is heard: a tab with nothing to lose takes the worker over and reloads by itself, once.
    await watch.heard(NEW); await settle();
    expect([watch.state.get(), worker.named, worker.waits, reloads, kept.value, kept.sets]).toEqual(["ready", [OWN, NEW], false, 1, NEW, 1]);
    await watch.heard(NEW); await worker.fireControllerChange();
    expect([worker.named, reloads, kept.sets]).toEqual([[OWN, NEW], 1, 1]);
  });

  it("aNewBundlesWorkerThatWaitsBeforeItsBundleIsHeardStaysWaitingUnderATabWithSomethingToLose", async () => {
    await watch.heard(OWN);
    lose = { ...clean, composerHasText: true };
    worker.waits = true; await worker.fireWaiting();
    expect([worker.named, worker.waits, reloads]).toEqual([[OWN], true, 0]);
    await watch.heard(NEW); await settle();
    // What it has to lose was asked, at the hearing: it reads Update ready, and the worker waits for John's Reload.
    expect([watch.state.get(), asked, worker.named, worker.waits, reloads, kept.value]).toEqual(["ready", 1, [OWN], true, 0, null]);
    await watch.reloadAsked();
    expect([worker.named, worker.waits, reloads, kept.value]).toEqual([[OWN, NEW], false, 1, null]);
  });

  // The port's wait for a takeover that a worker of another bundle does not
  // make lasts its 5 s. A takeover asked for by one bundle's name and still
  // on its way is not taken for one by another's: the tab's test for the
  // bundle heard meanwhile asks by that bundle's name, and is not left
  // waiting on a takeover that cannot come.
  it("a takeover on its way by one bundle's name does not stand in for one by another's", async () => {
    await watch.heard(OWN);
    worker.waits = true; worker.held = true; await worker.fireWaiting();
    expect(worker.named).toEqual([OWN]);
    await watch.heard(NEW); await settle();
    expect([worker.named, worker.waits, reloads]).toEqual([[OWN, NEW], true, 0]);
    // The same bundle heard again while both are on their way asks no third.
    await watch.heard(NEW); await worker.fireWaiting();
    expect(worker.named).toEqual([OWN, NEW]);
    await worker.letGo();
    expect([worker.named, worker.waits, reloads, kept.value, kept.sets]).toEqual([[OWN, NEW], false, 1, NEW, 1]);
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
    for (const one of [{ sheetOpen: true }, { holdRunning: true }, { composerHasText: true }, { outboxEmpty: false }]) {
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
    // `names` is the bundle by whose name the end asks a worker that still waits to take over; null where it asks none.
    const ends: { name: string; end: () => Promise<void>; reloads: number; names: string | null }[] = [
      { name: "stop", end: () => Promise.resolve(watch.stop()), reloads: 0, names: null },
      { name: "the gateway's own bundle", end: () => watch.heard(OWN), reloads: 0, names: OWN },
      { name: "his own Reload", end: async () => {
        void watch.reloadAsked();
        await settle();
      }, reloads: 1, names: NEW },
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
        // A worker that still waited when the page's own bundle was heard, or John tapped, was asked to take over
        // by that, by the bundle it names: the page's own, which this worker is not of, or the one heard, for
        // which a takeover already on its way is not asked for again.
        const before = step.activations === 1 ? [NEW] : [];
        const stillWaited = step.activations === 0 || step.at === null;
        const more = how.names !== null && stillWaited && !before.includes(how.names) ? [how.names] : [];
        expect([reloads, kept.sets, worker.named], label).toEqual([how.reloads, step.sets, [...before, ...more]]);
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

  // The whole-branch review's m16, case 2, parked for W7. A browser that has
  // service workers hands the watch a port also where the page's
  // registration failed: no worker of it ever waits, none is found by a
  // look, and neither moment comes. Such a page makes the test of a page
  // without a worker, once for a bundle.
  it("aPageWithoutAWorkerTestsOnceWhenItHearsOfAnotherBundle", async () => {
    worker.registers = false;
    await watch.heard(NEW); await watch.heard(NEW);
    expect([watch.state.get(), reloads, kept.value, kept.sets, asked, worker.updates, worker.named]).toEqual(["ready", 1, NEW, 1, 2, 0, []]);
    // With something to lose it does not, and the test is not made again for that bundle; it is for a later one.
    watch.stop(); worker = new FakeWorker(); worker.registers = false; watch = make(worker);
    kept.value = null; kept.sets = 0; reloads = 0; asked = 0;
    lose = { ...clean, outboxEmpty: false };
    await watch.heard(NEW); lose = clean; await watch.heard(NEW);
    expect([watch.state.get(), reloads, kept.value, asked, worker.updates]).toEqual(["ready", 0, null, 1, 0]);
    await watch.heard(LATER);
    expect([watch.state.get(), reloads, kept.value, asked, worker.updates]).toEqual(["ready", 1, LATER, 3, 0]);
  });

  // The page registers at the end of its start, after its first sync: a
  // bundle may be heard while the registration is not yet known to have
  // failed, and the worker was then asked to look. The test of a page
  // without a worker is made when the bundle is next heard, once.
  it("a registration that fails after the bundle was heard is tested for when the bundle is heard next, once", async () => {
    await watch.heard(NEW);
    expect([worker.updates, reloads, asked]).toEqual([1, 0, 0]);
    worker.registers = false;
    await watch.heard(NEW); await watch.heard(NEW);
    expect([watch.state.get(), worker.updates, reloads, kept.value, kept.sets, asked]).toEqual(["ready", 1, 1, NEW, 1, 2]);
  });

  it("a page whose registration failed is current at the gateway's own bundle, and his Reload goes at once", async () => {
    worker.registers = false;
    await watch.heard(OWN);
    expect([watch.state.get(), reloads, asked, worker.named]).toEqual(["current", 0, 0, []]);
    lose = { ...clean, sheetOpen: true };
    await watch.heard(NEW); await watch.reloadAsked();
    expect([reloads, watch.busy.get(), kept.value, worker.named]).toEqual([1, false, null, []]);
  });
});

// The re-reviewers' probe of two tabs (E1): the registration is the
// browser's, so a worker that comes to wait is told to every tab of it, and
// one that takes over changes every tab's controller.
// John's ruling of 2026-12-03: "If there is a button under my cursor, there
// should never, ever, be any way in which the content under that cursor can
// change without me explicitly changing it." A reload draws the page anew,
// so a tab reloads by itself only while he cannot have a pointer on it:
// hidden, or only just shown (app/unseen.ts). Until this ruling a tab on the
// stream's root reloaded once under his eyes.
describe("a page John may have a pointer on reloads for nothing by itself (his ruling of 2026-12-03)", () => {
  it("aPageThatIsShownReloadsAtNoneOfItsMomentsAndAsksNothing", async () => {
    away = false;
    await watch.heard(NEW);
    worker.waits = true; await worker.fireWaiting(); await worker.fireControllerChange(); await worker.fireBoth();
    await watch.heard(NEW); await watch.moment();
    // Nothing was asked of the tab, of the record or of the worker that waits: the line reads `Update ready`, and the reload is his press.
    expect([reloads, asked, kept.value, kept.sets, worker.activations, watch.state.get()]).toEqual([0, 0, null, 0, 0, "ready"]);
    await watch.reloadAsked();
    expect([reloads, worker.named]).toEqual([1, [NEW]]);
  });

  it("without a worker a page that is shown does not reload when the bundle is heard, and does at its next moment once it is hidden", async () => {
    watch.stop(); watch = make(null);
    away = false;
    await watch.heard(NEW); await watch.heard(NEW); await watch.moment();
    expect([reloads, asked, kept.value, watch.state.get()]).toEqual([0, 0, null, "ready"]);
    away = true; await watch.moment();
    expect([reloads, kept.value]).toEqual([1, NEW]);
  });

  it("aHiddenTabReloadsAtAMomentOfItsOwnUnderTheWorkerItHas", async () => {
    // The worker has been asked to look, and none has come to wait: the page's own moment does not wait for it.
    await watch.heard(NEW);
    expect([reloads, worker.updates, worker.waits]).toEqual([0, 1, false]);
    await watch.moment();
    expect([reloads, kept.value, worker.activations]).toEqual([1, NEW, 0]);
  });

  // A takeover can take seconds, and in Chromium as long as the old worker is kept from idling, which a hidden
  // page's own looks do (seen 2026-12-03: a hidden tab whose takeover outlasted its wait was never loaded again).
  // The worker the page has answers the load with the network's index, and the new page lets its own worker in.
  it("aMomentOfThePagesOwnAsksNoWorkerToTakeOverThoughOneWaits", async () => {
    away = false; await watch.heard(NEW); worker.waits = true; await worker.fireWaiting();
    expect(reloads).toBe(0);
    away = true; worker.held = true; worker.stays = true;
    await watch.moment();
    expect([reloads, worker.named, worker.waits, kept.value]).toEqual([1, [], true, NEW]);
  });

  it("each thing to lose keeps a hidden tab from reloading at its own moment, and it reloads at the moment after that is gone", async () => {
    await watch.heard(NEW);
    for (const one of [{ sheetOpen: true }, { holdRunning: true }, { composerHasText: true }, { outboxEmpty: false }]) {
      lose = { ...clean, ...one }; await watch.moment();
      expect([reloads, kept.value], JSON.stringify(one)).toEqual([0, null]);
    }
    // The hold ran out, the outbox emptied: the page's next look while it is hidden is the tab's moment.
    lose = clean; await watch.moment();
    expect([reloads, kept.value]).toEqual([1, NEW]);
  });

  it("a moment before any bundle was heard, while the page is current, and once the watch has stopped, reloads nothing", async () => {
    await watch.moment();
    await watch.heard(OWN); await watch.moment();
    expect([reloads, asked]).toEqual([0, 0]);
    await watch.heard(NEW); watch.stop(); await watch.moment();
    expect([reloads, asked]).toEqual([0, 0]);
  });

  it("aTabThatIsShownWhileItsTestIsOnItsWayDoesNotReload", async () => {
    // At each wait of the test: what it has to lose, the record's read, the record's write, and what it has to lose asked last.
    for (const step of [{ dep: "loses", nth: 1 }, { dep: "get", nth: 1 }, { dep: "set", nth: 1 }, { dep: "loses", nth: 2 }] as const) {
      watch.stop(); worker = new FakeWorker(); watch = make(worker);
      away = true; reloads = 0; kept = { value: null, sets: 0, getFails: null, setFails: null }; calls = { loses: 0, get: 0, set: 0 }; waiting = [];
      await watch.heard(NEW);
      holdAt = step;
      const moment = watch.moment(); await settle();
      expect(waiting.length, JSON.stringify(step)).toBe(1);
      // John comes back to the page while the test waits.
      away = false; await pass(); await moment;
      expect(reloads, JSON.stringify(step)).toBe(0);
      holdAt = null;
    }
  });

  it("a takeover at a worker's moment that outlasts the moment after a showing leaves the page as it is", async () => {
    await watch.heard(NEW); worker.waits = true; worker.held = true;
    const moment = worker.fireWaiting(); await settle();
    away = false; await worker.letGo(); await moment;
    expect([reloads, kept.value, watch.state.get()]).toEqual([0, null, "ready"]);
  });

  it("aPageKeptFromTheReloadAfterItWroteTheRecordIsNotHeldBackByItsOwnRecord", async () => {
    await watch.heard(NEW);
    holdAt = { dep: "loses", nth: 2 };
    const moment = watch.moment(); await settle();
    away = false; await pass(); await moment;
    // The record was written, and the page did not reload: it has not left, and its next moment while he is away reloads it.
    expect([reloads, kept.value, kept.sets]).toEqual([0, NEW, 1]);
    holdAt = null; away = true; await watch.moment();
    expect([reloads, kept.sets]).toEqual([1, 2]);
  });

  it("another page's record still holds a hidden tab back", async () => {
    kept.value = NEW; await watch.heard(NEW); await watch.moment();
    expect([reloads, kept.sets]).toEqual([0, 0]);
  });

  it("where it cannot be told whether he is at the page, nothing reloads by itself, and the fault is handed on", async () => {
    const unknown = new Error("no visibility");
    watch.stop();
    watch = new UpdateWatch({ ownBundle: OWN, worker: null, loses: () => Promise.resolve(clean), drops: () => null,
      unseen: () => {
        throw unknown;
      },
      reload: () => {
        reloads += 1;
      },
      reloadedFor: { get: () => Promise.resolve(null), set: () => Promise.resolve() },
      onFault: (error) => {
        faults.push(error);
      } });
    await watch.heard(NEW);
    expect([reloads, faults]).toEqual([0, [unknown]]);
  });
});

describe("two tabs over one registration (7.8)", () => {
  class Registration {
    waits = false;
    // The bundle of the worker that waits, and of the one in control.
    waitingBundle: string | null = null;
    active = OWN;
    updates = 0;
    // Each takeover a tab asked for while a worker waited: the tab, and the bundle it named.
    readonly asked: [string, string][] = [];
    // Each takeover that came of it: the tab, and the bundle of the worker that took over, which is the one it named.
    readonly told: [string, string][] = [];
    readonly #waiting = new Set<() => void>();
    readonly #controller = new Set<() => void>();

    port(tab: string): WorkerPort {
      return {
        registered: () => true,
        update: () => {
          this.updates += 1;
          return Promise.resolve();
        },
        waiting: () => this.waits,
        activateWaiting: (bundle) => {
          if (!this.waits || this.waitingBundle === null) return Promise.resolve();
          this.asked.push([tab, bundle]);
          // The worker takes over only for its own bundle's name.
          if (bundle !== this.waitingBundle) return Promise.resolve();
          this.told.push([tab, this.waitingBundle]);
          this.active = this.waitingBundle;
          this.waits = false;
          this.waitingBundle = null;
          for (const listener of [...this.#controller]) listener();
          return Promise.resolve();
        },
        onWaiting: (listener) => {
          this.#waiting.add(listener);
          return () => {
            this.#waiting.delete(listener);
          };
        },
        onControllerChange: (listener) => {
          this.#controller.add(listener);
          return () => {
            this.#controller.delete(listener);
          };
        },
      };
    }

    // A worker of `bundle` installed and waits; resolves once what the tabs' listeners began has run.
    async installs(bundle: string): Promise<void> {
      this.waits = true;
      this.waitingBundle = bundle;
      for (const listener of [...this.#waiting]) listener();
      await settle();
    }
  }

  // A tab of the browser: a watch of its own over the one registration and the one record.
  function tab(registration: Registration, name: string, loses: () => LoseInputs): { watch: UpdateWatch; reloads: () => number } {
    let count = 0;
    const one = new UpdateWatch({
      ownBundle: OWN,
      worker: registration.port(name),
      loses: () => Promise.resolve(loses()),
      drops: () => null,
      unseen: () => true,
      reload: () => {
        count += 1;
      },
      reloadedFor: {
        get: () => Promise.resolve(kept.value),
        set: (bundle) => {
          kept.value = bundle;
          kept.sets += 1;
          return Promise.resolve();
        },
      },
      onFault: (error) => {
        faults.push(error);
      },
    });
    return { watch: one, reloads: () => count };
  }

  // section 11's two pages: the first on Settings, the second with a sheet
  // open and a draft in it. The first hears of the new bundle by its sync;
  // the second has heard only its own when the worker comes to wait.
  it("aTabThatHasNotHeardOfTheNewBundleLeavesItsWorkerWaiting", async () => {
    const registration = new Registration();
    const first = tab(registration, "first", () => ({ ...clean, holdRunning: true }));
    let draft: LoseInputs = { ...clean, sheetOpen: true, composerHasText: true };
    const second = tab(registration, "second", () => draft);
    await first.watch.heard(OWN); await second.watch.heard(OWN);
    await first.watch.heard(NEW); await settle();
    expect(registration.updates).toBe(1);
    await registration.installs(NEW);
    // Neither tab may reload and John pressed nothing: the worker waits behind the active one. The second tab,
    // which has heard only its own bundle, asked by that name, and the new bundle's worker took nothing of it.
    expect([registration.asked, registration.told, registration.waits, registration.active]).toEqual([[["second", OWN]], [], true, OWN]);
    expect([first.reloads(), second.reloads(), first.watch.state.get(), second.watch.state.get()]).toEqual([0, 0, "ready", "current"]);
    // The second tab hears of the bundle by its stream: it keeps its draft and reads Update ready.
    await second.watch.heard(NEW); await settle();
    expect([registration.asked, registration.told, registration.waits, second.watch.state.get(), second.reloads(), kept.value])
      .toEqual([[["second", OWN]], [], true, "ready", 0, null]);
    // His Reload in the second tab takes the worker over; the first, an answer in its hold, stays at the controller's change.
    draft = clean;
    await second.watch.reloadAsked(); await settle();
    expect([registration.told, registration.active, first.reloads(), second.reloads(), kept.value]).toEqual([[["second", NEW]], NEW, 0, 1, null]);
    expect(faults).toEqual([]);
    first.watch.stop(); second.watch.stop();
  });

  it("aCleanTabThatHearsOfTheBundleAfterItsWorkerCameToWaitReloadsByItselfOnce", async () => {
    const registration = new Registration();
    const first = tab(registration, "first", () => ({ ...clean, holdRunning: true }));
    const second = tab(registration, "second", () => clean);
    await first.watch.heard(OWN); await second.watch.heard(OWN);
    await first.watch.heard(NEW); await settle();
    await registration.installs(NEW);
    expect([registration.asked, registration.told, registration.waits, second.reloads()]).toEqual([[["second", OWN]], [], true, 0]);
    await second.watch.heard(NEW); await settle();
    // The clean tab's own test took the worker over and reloaded it; the first tab has something to lose and stays.
    expect([registration.told, registration.waits, registration.active]).toEqual([[["second", NEW]], false, NEW]);
    expect([second.watch.state.get(), second.reloads(), first.watch.state.get(), first.reloads(), kept.value, kept.sets])
      .toEqual(["ready", 1, "ready", 0, NEW, 1]);
    expect(faults).toEqual([]);
    first.watch.stop(); second.watch.stop();
  });

  // One window alone: the browser's own update check finds the worker before hera's next frame names the bundle.
  it("oneWindowWhoseBrowserFoundTheWorkerFirstReloadsWhenTheBundleIsHeard", async () => {
    const registration = new Registration();
    const only = tab(registration, "only", () => clean);
    await only.watch.heard(OWN);
    await registration.installs(NEW);
    expect([registration.asked, registration.told, registration.waits, only.watch.state.get(), only.reloads()]).toEqual([[["only", OWN]], [], true, "current", 0]);
    await only.watch.heard(NEW); await settle();
    expect([registration.told, only.watch.state.get(), only.reloads(), kept.value]).toEqual([[["only", NEW]], "ready", 1, NEW]);
    expect(faults).toEqual([]);
    only.watch.stop();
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

  // The parity pass's Task 30: a personal item's condition is in the store
  // of drafts now, and a reload loses nothing of it, so his Reload asks
  // nothing for a condition alone. It asks for what memory alone holds still:
  // a letter he chose, which no store keeps, in the reply's line; and
  // anything a Positron item's letter sheet holds, in the Positron draft's.
  // `drops` is composed as the session composes it (`reloadDrops`): of the
  // kept letter sheets, whether anything of a Positron item is kept, and
  // whether a letter is.
  it("reloadAsksOnlyForALetterOrAPositronSheet", async () => {
    const sheets = new KeptLetters(), answers = { answer: (): Promise<null> => Promise.resolve(null) };
    const steward = show(sample("steward-ready")), work = show({ ...sample("steward-nix-ready"), positron: true });
    const held = (): void => {
      ({ positron, letter } = sheets.held());
    };
    await watch.heard(NEW);
    // A condition alone, a personal item's: his Reload goes at once.
    const mine = new ConditionSheet(answers, () => steward, sheets);
    mine.type("only on the staging lock");
    held(); await watch.reloadAsked();
    expect([sheets.held().any, watch.asking.get(), watch.asked(), reloads]).toEqual([true, false, null, 1]);
    // A letter chosen: the reply's question, with the condition or without it.
    mine.choose("B");
    held(); await watch.reloadAsked();
    expect([watch.asking.get(), watch.asked(), reloads]).toEqual([true, "replyBegun", 1]);
    watch.cancel();
    mine.type("");
    held(); await watch.reloadAsked();
    expect([watch.asking.get(), watch.asked(), reloads]).toEqual([true, "replyBegun", 1]);
    watch.cancel();
    // A Positron item's sheet with a condition alone: the Positron draft's question, since no store keeps a word of it.
    sheets.forget(steward.item.id);
    new ConditionSheet(answers, () => work, sheets).type("after the cache is warm");
    held(); await watch.reloadAsked();
    expect([watch.asking.get(), watch.asked(), reloads]).toEqual([true, "positronDraft", 1]);
    watch.cancel();
    // Nothing kept, nothing asked.
    sheets.forgetPositron();
    held(); await watch.reloadAsked();
    expect([sheets.held(), watch.asking.get(), reloads]).toEqual([{ any: false, positron: false, letter: false }, false, 2]);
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

  // The page asks only by the name of a bundle it has heard hera name: the
  // one heard last, its own or another. Before any was heard his Reload
  // asks no worker anything, and goes.
  it("his Reload names the bundle hera named last, and none before any was heard", async () => {
    worker.waits = true;
    await watch.reloadAsked();
    expect([worker.named, worker.waits, reloads]).toEqual([[], true, 1]);
    for (const [heard, named] of [[[OWN], OWN], [[NEW], NEW], [[NEW, OWN], OWN], [[OWN, NEW, LATER], LATER]] as const) {
      watch.stop(); worker = new FakeWorker(); watch = make(worker);
      reloads = 0;
      for (const bundle of heard) await watch.heard(bundle);
      worker.of = named; worker.waits = true;
      await watch.reloadAsked();
      expect([worker.named, worker.waits, reloads], heard.join()).toEqual([[named], false, 1]);
    }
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

  // The gateway is started anew at every deploy: his Reload gives hera its time to answer before it loads the page,
  // after the takeover, so that no load is made into that gap (the fast path, 2026-12-03).
  it("hisReloadWaitsForHeraToBeReachedAfterTheTakeoverAndThenLoads", async () => {
    const order: string[] = [];
    let reach: () => void = () => undefined;
    watch.stop();
    watch = new UpdateWatch({ ownBundle: OWN, worker, loses: () => Promise.resolve(clean), drops: () => null, unseen: () => false,
      reached: () => new Promise((resolve) => {
        order.push("reached asked, " + String(worker.activations) + " takeover");
        reach = resolve;
      }),
      reload: () => {
        order.push("reload");
        reloads += 1;
      },
      reloadedFor: { get: () => Promise.resolve(null), set: () => Promise.resolve() } });
    await watch.heard(NEW); worker.waits = true;
    const asked = watch.reloadAsked(); await settle();
    expect([reloads, watch.busy.get(), order]).toEqual([0, true, ["reached asked, 1 takeover"]]);
    reach(); await asked;
    expect([reloads, watch.busy.get(), order]).toEqual([1, false, ["reached asked, 1 takeover", "reload"]]);
  });

  it("a wait for hera that fails does not keep his Reload from going, and one that ends after the watch stopped reloads nothing", async () => {
    const unreachable = new Error("no look");
    let reach: () => void = () => undefined, fails = true;
    watch.stop();
    watch = new UpdateWatch({ ownBundle: OWN, worker: null, loses: () => Promise.resolve(clean), drops: () => null, unseen: () => false,
      reached: () => (fails ? Promise.reject(unreachable) : new Promise((resolve) => { reach = resolve; })),
      reload: () => {
        reloads += 1;
      },
      reloadedFor: { get: () => Promise.resolve(null), set: () => Promise.resolve() },
      onFault: (error) => {
        faults.push(error);
      } });
    await watch.reloadAsked();
    expect([reloads, faults]).toEqual([1, [unreachable]]);
    fails = false;
    const asked = watch.reloadAsked(); await settle();
    watch.stop(); reach(); await asked;
    expect(reloads).toBe(1);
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
    const bare = new UpdateWatch({ ownBundle: OWN, worker, loses: () => Promise.reject(new Error("unread")), drops: () => null, unseen: () => true,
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
