// The app's side of updates while the page is hidden and as it is shown
// again (the design, 9.3; John's ruling of 2026-12-03; src/core/app/inboxApp.ts):
// a hidden page looks at hera's build list as it is hidden and every
// HIDDEN_LOOK_MS after, and reloads
// by itself for the bundle it hears of; a page that is shown again looks
// once, at once, and reloads only in the moment before John can have a
// pointer on it; and a page he looks at reloads for nothing by itself. The
// page of these tests has no pairing and no worker, and has nothing to lose
// unless a test says what.
import { beforeEach, describe, expect, it } from "vitest";
import { HIDDEN_LOOK_MS, HIDE_LOOK_MS, REACH_MS } from "../../../src/core/app/inboxApp";
import type { InboxApp } from "../../../src/core/app/inboxApp";
import { IDLE_RELOAD_MS, SHOWN_GRACE_MS } from "../../../src/core/app/unseen";
import { reloadedFor } from "../../../src/core/store/marks";
import { BUNDLE, makeApp, setUp } from "../../support/app";
import type { AppBench } from "../../support/app";
import { settle } from "../../support/clock";
import { readText } from "../../support/node";

const NEW = "b".repeat(64);

let b: AppBench;
// What hera's build list names now, null where it cannot be read; how often it was looked at; and how often the page was told to reload.
let serves: string | null;
let looks: number;
let reloads: number;
// A look that waits until the test lets it go; null for none.
let held: Promise<void> | null;
let rests: boolean;

function page(): InboxApp {
  return makeApp(b, {
    served: async () => {
      looks += 1;
      const answer = serves;
      if (held !== null) await held;
      return answer;
    },
    pointerRests: () => rests,
    reload: () => {
      reloads += 1;
    },
  });
}

// A page loaded in front, started, and past the moment after its load, in which it looked once: the counts begin at nought from here.
async function inFront(app: InboxApp = page()): Promise<InboxApp> {
  await app.start(true);
  await b.clock.advance(SHOWN_GRACE_MS);
  looks = 0; reloads = 0;
  return app;
}

beforeEach(async () => {
  b = await setUp();
  serves = BUNDLE; looks = 0; reloads = 0; held = null; rests = false;
});

describe("a hidden page (9.3; 2026-12-03)", () => {
  it("aHiddenPageLooksEveryTwentySecondsAndReloadsForTheBundleItHears", async () => {
    const app = await inFront();
    app.setVisible(false); await settle();
    // No look in the turn of the hiding, which is the turn of an unload too: the first comes HIDE_LOOK_MS after it, and the next HIDDEN_LOOK_MS after that.
    expect([looks, reloads]).toEqual([0, 0]);
    await b.clock.advance(HIDE_LOOK_MS - 1);
    expect(looks).toBe(0);
    await b.clock.advance(1);
    expect([looks, reloads]).toEqual([1, 0]);
    await b.clock.advance(HIDDEN_LOOK_MS - 1);
    expect(looks).toBe(1);
    await b.clock.advance(1);
    expect([looks, reloads, app.update.state.get()]).toEqual([2, 0, "current"]);
    serves = NEW;
    await b.clock.advance(HIDDEN_LOOK_MS);
    expect([looks, reloads, app.update.state.get(), await reloadedFor(b.db)]).toEqual([3, 1, "ready", NEW]);
    expect([HIDE_LOOK_MS, HIDDEN_LOOK_MS]).toEqual([250, 20_000]);
  });

  it("aPageLoadedHiddenLooksAtItsStartAndOnFromThere", async () => {
    const app = page();
    await app.start(false); await b.clock.advance(HIDE_LOOK_MS);
    expect([looks, reloads]).toEqual([1, 0]);
    serves = NEW;
    await b.clock.advance(HIDDEN_LOOK_MS);
    expect([looks, reloads, app.update.state.get()]).toEqual([2, 1, "ready"]);
  });

  it("aPageThatHeardOfTheUpdateWhileShownReloadsAsItIsHidden", async () => {
    const app = await inFront();
    await app.update.heard(NEW); await app.update.moment();
    expect([reloads, app.update.state.get()]).toEqual([0, "ready"]);
    serves = NEW;
    app.setVisible(false); await b.clock.advance(HIDE_LOOK_MS);
    expect([reloads, looks]).toEqual([1, 1]);
  });

  it("a build list that cannot be read changes nothing, and the page looks again", async () => {
    const app = await inFront();
    serves = null;
    app.setVisible(false); await b.clock.advance(HIDE_LOOK_MS + HIDDEN_LOOK_MS);
    expect([looks, reloads, app.update.state.get()]).toEqual([2, 0, "current"]);
    serves = NEW; await b.clock.advance(HIDDEN_LOOK_MS);
    expect([looks, reloads]).toEqual([3, 1]);
  });

  // The tab's own moment follows hera's own word alone: a page that knows of the update, and cannot reach hera
  // as it is hidden, makes no load that hera could not answer, and reloads at the look that hera answers.
  it("aHiddenPageThatCannotReachHeraDoesNotReloadUntilHeraAnswers", async () => {
    const app = await inFront();
    await app.update.heard(NEW);
    serves = null;
    app.setVisible(false); await b.clock.advance(HIDE_LOOK_MS);
    expect([looks, reloads, app.update.state.get()]).toEqual([1, 0, "ready"]);
    await b.clock.advance(HIDDEN_LOOK_MS);
    expect([looks, reloads]).toEqual([2, 0]);
    serves = NEW; await b.clock.advance(HIDDEN_LOOK_MS);
    expect([looks, reloads]).toEqual([3, 1]);
  });

  it("aHiddenPageWithSomethingToLoseReloadsAtTheLookAfterThatIsGone", async () => {
    let sheetOpen = true;
    const app = makeApp(b, { served: () => { looks += 1; return Promise.resolve(NEW); }, reload: () => { reloads += 1; },
      screen: () => ({ route: "stream", overRoot: false, sheetOpen }) });
    await inFront(app);
    app.setVisible(false);
    await b.clock.advance(HIDE_LOOK_MS + HIDDEN_LOOK_MS);
    expect([looks, reloads, app.update.state.get()]).toEqual([2, 0, "ready"]);
    sheetOpen = false;
    await b.clock.advance(HIDDEN_LOOK_MS);
    expect([looks, reloads]).toEqual([3, 1]);
  });

  // Since the ruling a tab reloads by itself on every route: a reload keeps the route and what stands over its
  // root, and what it draws anew is under no pointer.
  it("aHiddenPageReloadsWhateverItsRouteAndWhateverStandsOverItsRoot", async () => {
    for (const [route, overRoot] of [["item", true], ["history", false], ["fleet", true], ["health", false], ["settings", false], ["pair", false]] as const) {
      b = await setUp();
      let names: string = BUNDLE;
      const app = makeApp(b, { served: () => { looks += 1; return Promise.resolve(names); }, reload: () => { reloads += 1; },
        screen: () => ({ route, overRoot, sheetOpen: false, typing: false }) });
      await inFront(app);
      names = NEW;
      app.setVisible(false); await b.clock.advance(HIDE_LOOK_MS);
      expect([looks, reloads], route).toEqual([1, 1]);
    }
  });

  // A field of the page that holds text, whichever screen's: the History's search, a quick reply half written.
  it("aFieldThatHoldsTextKeepsAHiddenPageUntilItIsEmpty", async () => {
    let typing = true;
    const app = makeApp(b, { served: () => { looks += 1; return Promise.resolve(NEW); }, reload: () => { reloads += 1; },
      screen: () => ({ route: "history", overRoot: false, sheetOpen: false, typing }) });
    await inFront(app);
    app.setVisible(false); await b.clock.advance(HIDE_LOOK_MS);
    expect([looks, reloads, app.update.state.get()]).toEqual([1, 0, "ready"]);
    typing = false;
    await b.clock.advance(HIDDEN_LOOK_MS);
    expect([looks, reloads]).toEqual([2, 1]);
  });

  // A code that was offered is the page's memory alone, its link having left the address at the page's start: a
  // reload would drop the pairing John began.
  it("aPairingUnderWayKeepsAHiddenPage", async () => {
    const app = await inFront();
    await app.offerCode("day6-mTEWr8OgGabwfPAjg");
    expect(app.pairing.step.get().name).toBe("ready");
    serves = NEW;
    app.setVisible(false); await b.clock.advance(HIDE_LOOK_MS);
    await b.clock.advance(HIDDEN_LOOK_MS);
    expect([looks, reloads, app.update.state.get()]).toEqual([2, 0, "ready"]);
  });

  it("a page that is handed no look makes none, and sets no timer for one", async () => {
    const app = makeApp(b);
    await app.start(true); await settle();
    const before = b.clock.pending;
    app.setVisible(false); await b.clock.advance(HIDE_LOOK_MS);
    expect(b.clock.pending).toBe(before);
  });
});

describe("a page that is shown again (9.3; 2026-12-03)", () => {
  it("aPageShownAgainLooksAtOnceAndReloadsBeforeHeCanHaveAPointerOnIt", async () => {
    const app = await inFront();
    app.setVisible(false); await b.clock.advance(HIDE_LOOK_MS);
    serves = NEW;
    app.setVisible(true); await settle();
    expect([looks, reloads]).toEqual([2, 1]);
  });

  it("theLooksOfAHiddenPageEndWhenItIsShown", async () => {
    const app = await inFront();
    app.setVisible(false); await b.clock.advance(HIDE_LOOK_MS + HIDDEN_LOOK_MS);
    app.setVisible(true); await settle();
    expect(looks).toBe(3);
    await b.clock.advance(10 * HIDDEN_LOOK_MS);
    expect([looks, reloads]).toEqual([3, 0]);
  });

  it("hisFirstInputKeepsThePageHeIsShown", async () => {
    const app = await inFront();
    app.setVisible(false); await b.clock.advance(HIDE_LOOK_MS);
    serves = NEW;
    // He touches the page as it is shown, before the look has answered.
    app.setVisible(true); app.touched(); await settle();
    expect([looks, reloads, app.update.state.get()]).toEqual([2, 0, "ready"]);
    // And it does not reload under him later: only once it is hidden again.
    await b.clock.advance(60_000);
    expect(reloads).toBe(0);
    app.setVisible(false); await b.clock.advance(HIDE_LOOK_MS);
    expect(reloads).toBe(1);
  });

  it("aLookThatAnswersAfterTheMomentReloadsNothing", async () => {
    const app = await inFront();
    app.setVisible(false); await b.clock.advance(HIDE_LOOK_MS);
    serves = NEW;
    let letGo: () => void = () => undefined;
    held = new Promise((resolve) => { letGo = resolve; });
    app.setVisible(true); await settle();
    await b.clock.advance(SHOWN_GRACE_MS);
    letGo(); await settle();
    expect([looks, reloads, app.update.state.get()]).toEqual([2, 0, "ready"]);
  });

  it("aPointerThatRestsOnThePageKeepsIt", async () => {
    const app = await inFront();
    app.setVisible(false); await b.clock.advance(HIDE_LOOK_MS);
    serves = NEW; rests = true;
    app.setVisible(true); await settle();
    expect([looks, reloads, app.update.state.get()]).toEqual([2, 0, "ready"]);
  });

  it("aPageLoadedInFrontReloadsForNothingByItselfOnceTheMomentAfterItsLoadIsOver", async () => {
    const app = await inFront();
    await app.update.heard(NEW); await app.update.moment();
    await b.clock.advance(60_000);
    expect([reloads, looks, app.update.state.get(), await reloadedFor(b.db)]).toEqual([0, 0, "ready", null]);
  });

  // A page that was loaded from a worker's kept index, an earlier build's, as it is when hera did not answer the
  // navigation in time: it looks once at its start, hears, and is loaded anew before he can have a pointer on it.
  it("aPageLoadedInFrontFromAnEarlierBuildsIndexLooksOnceAndReloadsInTheMomentAfterItsLoad", async () => {
    serves = NEW;
    const app = page();
    await app.start(true); await settle();
    expect([looks, reloads, app.update.state.get(), await reloadedFor(b.db)]).toEqual([1, 1, "ready", NEW]);
  });

  it("an input of his in the moment after the load keeps the page he opened, which reads that an update is ready", async () => {
    serves = NEW;
    let letGo: () => void = () => undefined;
    held = new Promise((resolve) => { letGo = resolve; });
    const app = page();
    await app.start(true); await settle();
    app.touched(); letGo(); await settle();
    expect([looks, reloads, app.update.state.get()]).toEqual([1, 0, "ready"]);
  });

  // The record holds a page that the reload brought back on the earlier build once more, hera's index and its
  // word of the bundle disagreeing, or the index kept by a worker again: no page reloads twice for a bundle.
  it("aPageBroughtBackOnTheEarlierBuildByItsReloadDoesNotReloadAgain", async () => {
    serves = NEW;
    await page().start(true); await settle();
    expect(reloads).toBe(1);
    await page().start(true); await settle();
    expect([reloads, looks]).toEqual([1, 2]);
  });

  it("told that it is visible while it is, the page makes no look", async () => {
    const app = await inFront();
    app.setVisible(true); await settle();
    expect(looks).toBe(0);
  });
});

// The gateway is started anew at every deploy, within a second or two (the
// fast path): a load made into that gap finds no index, and a page without a
// worker would be left on the browser's own error. His Reload looks first,
// and waits for hera to answer.
describe("John's Reload while hera is being started again (9.3; 2026-12-03)", () => {
  it("hisReloadGoesAtOnceWhileHeraAnswers", async () => {
    const app = await inFront();
    await app.update.reloadAsked();
    expect([looks, reloads]).toEqual([1, 1]);
  });

  it("hisReloadWaitsUntilHeraAnswersAgain", async () => {
    const app = await inFront();
    serves = null;
    const asked = app.update.reloadAsked(); await settle();
    expect([looks, reloads, app.update.busy.get()]).toEqual([1, 0, true]);
    // hera is gone for two seconds: a look every half second, and no load.
    await b.clock.advance(2_000);
    expect([looks, reloads, app.update.busy.get()]).toEqual([5, 0, true]);
    serves = BUNDLE;
    await b.clock.advance(500); await asked;
    expect([looks, reloads, app.update.busy.get()]).toEqual([6, 1, false]);
  });

  it("hisReloadGoesAllTheSameOnceHeraHasNotAnsweredForTenSeconds", async () => {
    const app = await inFront();
    serves = null;
    const asked = app.update.reloadAsked();
    await b.clock.advance(REACH_MS - 1_000);
    expect(reloads).toBe(0);
    await b.clock.advance(1_000); await asked;
    expect([reloads, app.update.busy.get(), REACH_MS]).toEqual([1, false, 10_000]);
  });

  it("a page that is handed no look reloads at his press at once", async () => {
    const app = makeApp(b, { reload: () => { reloads += 1; } });
    await app.start(true); await settle();
    await app.update.reloadAsked();
    expect(reloads).toBe(1);
  });
});

// A browser tells a page that is unloaded that it is hidden on its way out,
// and a look begun then is cut by the unload, which WebKit writes as an
// error of the page (`Fetch API cannot load .../build.json due to access
// control checks`; the served build of 2026-12-03, at every reload). The
// page is told that it is leaving, by its `pagehide`.
describe("a page that is being unloaded (9.3; 2026-12-03)", () => {
  // Each look's signal, in order, and a look that waits until the test lets it go.
  let signals: (AbortSignal | undefined)[];
  let answer: (bundle: string | null) => void;
  function leavingPage(): InboxApp {
    signals = [];
    return makeApp(b, {
      served: (signal) => {
        looks += 1;
        signals.push(signal);
        return new Promise((resolve) => { answer = resolve; });
      },
      reload: () => {
        reloads += 1;
      },
    });
  }

  it("aPageToldItIsLeavingBeginsNoLookWhenItIsThenToldItIsHidden", async () => {
    const app = leavingPage();
    await app.start(true); await settle();
    answer(BUNDLE); await settle();
    // The one timer a shown page keeps is for the time at which he will have left it alone (J209): the leaving takes it.
    expect(b.clock.pending).toBe(1);
    app.leaving();
    app.setVisible(false); await b.clock.advance(HIDE_LOOK_MS);
    // No look, and no timer for a later one.
    expect([looks, b.clock.pending]).toEqual([1, 0]);
    await b.clock.advance(3 * HIDDEN_LOOK_MS);
    expect(looks).toBe(1);
  });

  it("aPageToldItIsHiddenAndThenThatItIsLeavingBeginsNoLookEither", async () => {
    const app = leavingPage();
    await app.start(true); await settle();
    answer(BUNDLE); await settle();
    // Hidden first, as a browser may tell it: the look that the hiding owes is not begun in that turn, and the leaving takes it.
    app.setVisible(false);
    expect(looks).toBe(1);
    app.leaving();
    await b.clock.advance(3 * HIDDEN_LOOK_MS);
    expect(looks).toBe(1);
  });

  it("theLookOnItsWayIsGivenUpAtTheLeavingAndWhatItCameToIsHeardByNothing", async () => {
    const app = leavingPage();
    await app.start(true); await settle();
    answer(BUNDLE); await settle();
    // A hidden page's look is on its way when the page is unloaded.
    app.setVisible(false); await b.clock.advance(HIDE_LOOK_MS);
    expect([looks, signals[1]?.aborted]).toEqual([2, false]);
    app.leaving();
    expect(signals[1]?.aborted).toBe(true);
    // Whatever the look came to, the page that is leaving hears nothing of it, reloads for nothing, and looks no more.
    answer(NEW); await settle();
    await b.clock.advance(3 * HIDDEN_LOOK_MS);
    expect([looks, reloads, app.update.state.get()]).toEqual([2, 0, "current"]);
  });

  it("aPageThatIsShownAfterAllWasNotUnloadedAndLooksAgain", async () => {
    const app = leavingPage();
    await app.start(true); await settle();
    answer(BUNDLE); await settle();
    app.leaving();
    app.setVisible(false); await b.clock.advance(HIDE_LOOK_MS);
    expect(looks).toBe(1);
    // Kept by its browser and brought back, or only put away by a browser that told `pagehide` of it.
    app.setVisible(true); await settle();
    expect([looks, signals[1]?.aborted]).toEqual([2, false]);
    answer(BUNDLE); await settle();
    app.setVisible(false); await b.clock.advance(HIDE_LOOK_MS);
    expect(looks).toBe(3);
  });

  it("thePagesStartTellsTheAppOfItsLeavingAndHandsTheLookItsSignal", () => {
    const main = readText("src/main.tsx");
    expect(main).toContain('window.addEventListener("pagehide", () => app.leaving());');
    expect(main).toContain("served: (signal) => servedBundle((input, init) => window.fetch(input, init), location.origin, signal),");
  });
});

// J209, John's choice of 2026-12-09: a tab that is shown reloads itself for
// a new version once he has given it no input for two minutes and it has
// nothing to lose. Until then a shown tab reloaded for nothing by itself
// (his ruling of 2026-12-03), and a fix served that day never reached the
// tab he had in front.
describe("a shown page that he has left alone (J209; 2026-12-09)", () => {
  // A page in front that has heard, past the moment after its load, that hera serves another bundle: it reads that an update is ready.
  async function owedAReload(app: InboxApp = page()): Promise<InboxApp> {
    await inFront(app);
    serves = NEW;
    await app.update.heard(NEW); await app.update.moment();
    expect([reloads, app.update.state.get()]).toEqual([0, "ready"]);
    return app;
  }

  it("leftAloneForLessThanTwoMinutesItReloadsForNothing", async () => {
    const app = await owedAReload();
    // inFront let the moment after the load pass: SHOWN_GRACE_MS of the two minutes are gone.
    await b.clock.advance(IDLE_RELOAD_MS - SHOWN_GRACE_MS - 1);
    expect([looks, reloads, app.update.state.get(), await reloadedFor(b.db)]).toEqual([0, 0, "ready", null]);
  });

  it("leftAloneForTwoMinutesWithNothingToLoseItLooksAtHerasBuildListAndReloadsOnce", async () => {
    const app = await owedAReload();
    await b.clock.advance(IDLE_RELOAD_MS - SHOWN_GRACE_MS - 1);
    expect(reloads).toBe(0);
    await b.clock.advance(1);
    // The look first, hera's own word of the bundle just heard, and then the reload, with the browser's record written.
    expect([looks, reloads, app.update.state.get(), await reloadedFor(b.db)]).toEqual([1, 1, "ready", NEW]);
    // Once: the page was told to reload, and is told no more, however long it stands.
    await b.clock.advance(10 * IDLE_RELOAD_MS);
    expect(reloads).toBe(1);
  });

  it("anInputAtOneFiftyNineBeginsTheTwoMinutesAnew", async () => {
    const app = await owedAReload();
    await b.clock.advance(IDLE_RELOAD_MS - SHOWN_GRACE_MS - 1_000);
    app.touched();
    await b.clock.advance(IDLE_RELOAD_MS - 1);
    expect([looks, reloads]).toEqual([0, 0]);
    await b.clock.advance(1);
    expect([looks, reloads]).toEqual([1, 1]);
  });

  it("eachInputOfAPageThatIsNeverLeftAloneKeepsItForAsLongAsTheyCome", async () => {
    const app = await owedAReload();
    for (let minutes = 0; minutes < 10; minutes += 1) {
      await b.clock.advance(60_000);
      app.touched();
    }
    expect([looks, reloads, app.update.state.get()]).toEqual([0, 0, "ready"]);
  });

  it("leftAloneForTwoMinutesWithSomethingToLoseItStaysAndReloadsAtTheLookAfterThatIsGone", async () => {
    let sheetOpen = true;
    const app = await owedAReload(makeApp(b, { served: () => { looks += 1; return Promise.resolve(serves); }, reload: () => { reloads += 1; },
      screen: () => ({ route: "stream", overRoot: false, sheetOpen }) }));
    await b.clock.advance(IDLE_RELOAD_MS);
    expect([looks, reloads, app.update.state.get(), await reloadedFor(b.db)]).toEqual([1, 0, "ready", null]);
    // Still left alone, it looks again every HIDDEN_LOOK_MS, as a hidden page does: his answer's hold ran out, the sheet went with it.
    await b.clock.advance(HIDDEN_LOOK_MS);
    expect([looks, reloads]).toEqual([2, 0]);
    sheetOpen = false;
    await b.clock.advance(HIDDEN_LOOK_MS);
    expect([looks, reloads, await reloadedFor(b.db)]).toEqual([3, 1, NEW]);
  });

  it("aFieldThatHoldsTextKeepsAPageThatWasLeftAlone", async () => {
    const app = await owedAReload(makeApp(b, { served: () => { looks += 1; return Promise.resolve(serves); }, reload: () => { reloads += 1; },
      screen: () => ({ route: "item", overRoot: true, sheetOpen: false, typing: true }) }));
    await b.clock.advance(IDLE_RELOAD_MS + 3 * HIDDEN_LOOK_MS);
    expect([looks, reloads, app.update.state.get()]).toEqual([4, 0, "ready"]);
  });

  it("whereHeraDoesNotAnswerTheLookNothingReloadsUntilItDoes", async () => {
    const app = await owedAReload();
    serves = null;
    await b.clock.advance(IDLE_RELOAD_MS);
    expect([looks, reloads]).toEqual([1, 0]);
    serves = NEW;
    await b.clock.advance(HIDDEN_LOOK_MS);
    expect([looks, reloads]).toEqual([2, 1]);
    void app;
  });

  it("aPageThatRunsWhatHeraServesLooksAtNothingHoweverLongItIsLeftAlone", async () => {
    const app = await inFront();
    await b.clock.advance(10 * IDLE_RELOAD_MS);
    expect([looks, reloads, app.update.state.get()]).toEqual([0, 0, "current"]);
  });

  it("aPageLeftAloneThatThenHearsOfTheBundleByItsStreamReloadsOnThatWord", async () => {
    const app = await inFront();
    await b.clock.advance(IDLE_RELOAD_MS);
    // hera's own word, just heard by a frame of the stream: the tab's moment, with no look before it.
    await app.update.heard(NEW); await app.update.moment();
    expect([looks, reloads, await reloadedFor(b.db)]).toEqual([0, 1, NEW]);
  });

  it("aPageHeCameBackToHasTheMomentAfterItsShowingAndThenTheWholeTwoMinutesAgain", async () => {
    const app = await owedAReload();
    serves = BUNDLE;
    app.setVisible(false); await b.clock.advance(HIDE_LOOK_MS);
    expect([looks, reloads, app.update.state.get()]).toEqual([1, 0, "current"]);
    await b.clock.advance(3_600_000);
    looks = 0;
    // Shown again under his pointer, and hera serves another bundle by then: the page reads that an update is ready, and stays.
    serves = NEW; rests = true;
    app.setVisible(true); await settle();
    expect([looks, reloads, app.update.state.get()]).toEqual([1, 0, "ready"]);
    await b.clock.advance(IDLE_RELOAD_MS - 1);
    expect([looks, reloads]).toEqual([1, 0]);
    await b.clock.advance(1);
    expect([looks, reloads]).toEqual([2, 1]);
  });

  it("aHiddenPageIsAsBeforeAndSetsNoTimerOfThisRule", async () => {
    const app = await owedAReload();
    serves = null;
    app.setVisible(false); await b.clock.advance(HIDE_LOOK_MS);
    // One timer, a hidden page's next look, and no other: the rule of a shown page waits for nothing here.
    expect([looks, reloads, b.clock.pending]).toEqual([1, 0, 1]);
    serves = NEW;
    await b.clock.advance(HIDDEN_LOOK_MS);
    expect([looks, reloads]).toEqual([2, 1]);
    void app;
  });

  it("aPageThatIsLeavingAndAPageHandedNoLookSetNoTimerOfThisRule", async () => {
    const app = await owedAReload();
    expect(b.clock.pending).toBe(1);
    app.leaving();
    expect(b.clock.pending).toBe(0);
    const bare = makeApp(b, { reload: () => { reloads += 1; } });
    await bare.start(true); await settle();
    expect(b.clock.pending).toBe(0);
  });
});
