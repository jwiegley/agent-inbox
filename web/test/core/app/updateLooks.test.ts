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
import { HIDDEN_LOOK_MS } from "../../../src/core/app/inboxApp";
import type { InboxApp } from "../../../src/core/app/inboxApp";
import { SHOWN_GRACE_MS } from "../../../src/core/app/unseen";
import { reloadedFor } from "../../../src/core/store/marks";
import { BUNDLE, makeApp, setUp } from "../../support/app";
import type { AppBench } from "../../support/app";
import { settle } from "../../support/clock";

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

beforeEach(async () => {
  b = await setUp();
  serves = BUNDLE; looks = 0; reloads = 0; held = null; rests = false;
});

describe("a hidden page (9.3; 2026-12-03)", () => {
  it("aHiddenPageLooksEveryTwentySecondsAndReloadsForTheBundleItHears", async () => {
    const app = page();
    await app.start(true);
    app.setVisible(false); await settle();
    // One look as it is hidden, and the next HIDDEN_LOOK_MS after it.
    expect([looks, reloads]).toEqual([1, 0]);
    await b.clock.advance(HIDDEN_LOOK_MS - 1);
    expect(looks).toBe(1);
    await b.clock.advance(1);
    expect([looks, reloads, app.update.state.get()]).toEqual([2, 0, "current"]);
    serves = NEW;
    await b.clock.advance(HIDDEN_LOOK_MS);
    expect([looks, reloads, app.update.state.get(), await reloadedFor(b.db)]).toEqual([3, 1, "ready", NEW]);
    expect(HIDDEN_LOOK_MS).toBe(20_000);
  });

  it("aPageLoadedHiddenLooksToo", async () => {
    const app = page();
    serves = NEW;
    await app.start(false);
    await b.clock.advance(HIDDEN_LOOK_MS);
    expect([looks, reloads]).toEqual([1, 1]);
    void app;
  });

  it("aPageThatHeardOfTheUpdateWhileShownReloadsAsItIsHidden", async () => {
    const app = page();
    await app.start(true);
    await app.update.heard(NEW); await app.update.moment();
    expect([reloads, app.update.state.get()]).toEqual([0, "ready"]);
    serves = NEW;
    app.setVisible(false); await settle();
    expect([reloads, looks]).toEqual([1, 1]);
  });

  it("a build list that cannot be read changes nothing, and the page looks again", async () => {
    const app = page();
    await app.start(true);
    serves = null;
    app.setVisible(false); await b.clock.advance(HIDDEN_LOOK_MS);
    expect([looks, reloads, app.update.state.get()]).toEqual([2, 0, "current"]);
    serves = NEW; await b.clock.advance(HIDDEN_LOOK_MS);
    expect([looks, reloads]).toEqual([3, 1]);
  });

  // The tab's own moment follows hera's own word alone: a page that knows of the update, and cannot reach hera
  // as it is hidden, makes no load that hera could not answer, and reloads at the look that hera answers.
  it("aHiddenPageThatCannotReachHeraDoesNotReloadUntilHeraAnswers", async () => {
    const app = page();
    await app.start(true);
    await app.update.heard(NEW);
    serves = null;
    app.setVisible(false); await settle();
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
    await app.start(true);
    app.setVisible(false);
    await b.clock.advance(HIDDEN_LOOK_MS);
    expect([looks, reloads, app.update.state.get()]).toEqual([2, 0, "ready"]);
    sheetOpen = false;
    await b.clock.advance(HIDDEN_LOOK_MS);
    expect([looks, reloads]).toEqual([3, 1]);
  });

  // Since the ruling a tab reloads by itself on every route: a reload keeps the route and what stands over its
  // root, and what it draws anew is under no pointer.
  it("aHiddenPageReloadsWhateverItsRouteAndWhateverStandsOverItsRoot", async () => {
    for (const [route, overRoot] of [["item", true], ["history", false], ["fleet", true], ["health", false], ["settings", false], ["pair", false]] as const) {
      b = await setUp(); reloads = 0; looks = 0;
      const app = makeApp(b, { served: () => { looks += 1; return Promise.resolve(NEW); }, reload: () => { reloads += 1; },
        screen: () => ({ route, overRoot, sheetOpen: false, typing: false }) });
      await app.start(true);
      app.setVisible(false); await settle();
      expect([looks, reloads], route).toEqual([1, 1]);
    }
  });

  // A field of the page that holds text, whichever screen's: the History's search, a quick reply half written.
  it("aFieldThatHoldsTextKeepsAHiddenPageUntilItIsEmpty", async () => {
    let typing = true;
    const app = makeApp(b, { served: () => { looks += 1; return Promise.resolve(NEW); }, reload: () => { reloads += 1; },
      screen: () => ({ route: "history", overRoot: false, sheetOpen: false, typing }) });
    await app.start(true);
    app.setVisible(false); await settle();
    expect([looks, reloads, app.update.state.get()]).toEqual([1, 0, "ready"]);
    typing = false;
    await b.clock.advance(HIDDEN_LOOK_MS);
    expect([looks, reloads]).toEqual([2, 1]);
  });

  // A code that was offered is the page's memory alone, its link having left the address at the page's start: a
  // reload would drop the pairing John began.
  it("aPairingUnderWayKeepsAHiddenPage", async () => {
    const app = page();
    await app.start(true);
    await app.offerCode("day6-mTEWr8OgGabwfPAjg");
    expect(app.pairing.step.get().name).toBe("ready");
    serves = NEW;
    app.setVisible(false); await settle();
    await b.clock.advance(HIDDEN_LOOK_MS);
    expect([looks, reloads, app.update.state.get()]).toEqual([2, 0, "ready"]);
  });

  it("a page that is handed no look makes none, and sets no timer for one", async () => {
    const app = makeApp(b);
    await app.start(true);
    const before = b.clock.pending;
    app.setVisible(false); await settle();
    expect(b.clock.pending).toBe(before);
  });
});

describe("a page that is shown again (9.3; 2026-12-03)", () => {
  it("aPageShownAgainLooksAtOnceAndReloadsBeforeHeCanHaveAPointerOnIt", async () => {
    const app = page();
    await app.start(true);
    app.setVisible(false); await settle();
    serves = NEW;
    app.setVisible(true); await settle();
    expect([looks, reloads]).toEqual([2, 1]);
  });

  it("theLooksOfAHiddenPageEndWhenItIsShown", async () => {
    const app = page();
    await app.start(true);
    app.setVisible(false); await b.clock.advance(HIDDEN_LOOK_MS);
    app.setVisible(true); await settle();
    expect(looks).toBe(3);
    await b.clock.advance(10 * HIDDEN_LOOK_MS);
    expect([looks, reloads]).toEqual([3, 0]);
  });

  it("hisFirstInputKeepsThePageHeIsShown", async () => {
    const app = page();
    await app.start(true);
    app.setVisible(false); await settle();
    serves = NEW;
    // He touches the page as it is shown, before the look has answered.
    app.setVisible(true); app.touched(); await settle();
    expect([looks, reloads, app.update.state.get()]).toEqual([2, 0, "ready"]);
    // And it does not reload under him later: only once it is hidden again.
    await b.clock.advance(60_000);
    expect(reloads).toBe(0);
    app.setVisible(false); await settle();
    expect(reloads).toBe(1);
  });

  it("aLookThatAnswersAfterTheMomentReloadsNothing", async () => {
    const app = page();
    await app.start(true);
    app.setVisible(false); await settle();
    serves = NEW;
    let letGo: () => void = () => undefined;
    held = new Promise((resolve) => { letGo = resolve; });
    app.setVisible(true); await settle();
    await b.clock.advance(SHOWN_GRACE_MS);
    letGo(); await settle();
    expect([looks, reloads, app.update.state.get()]).toEqual([2, 0, "ready"]);
  });

  it("aPointerThatRestsOnThePageKeepsIt", async () => {
    const app = page();
    await app.start(true);
    app.setVisible(false); await settle();
    serves = NEW; rests = true;
    app.setVisible(true); await settle();
    expect([looks, reloads, app.update.state.get()]).toEqual([2, 0, "ready"]);
  });

  it("aPageLoadedInFrontReloadsForNothingByItself", async () => {
    const app = page();
    await app.start(true);
    await app.update.heard(NEW); await app.update.moment();
    await b.clock.advance(60_000);
    expect([reloads, looks, app.update.state.get(), await reloadedFor(b.db)]).toEqual([0, 0, "ready", null]);
  });

  it("told that it is visible while it is, the page makes no look", async () => {
    const app = page();
    await app.start(true);
    app.setVisible(true); await settle();
    expect(looks).toBe(0);
  });
});
