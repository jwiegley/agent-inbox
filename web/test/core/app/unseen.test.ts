// Whether John cannot have a pointer on the page (his ruling of 2026-12-03;
// src/core/app/unseen.ts): while it is hidden, and in the moment after it
// was shown again, which his first input ends, a second ends, and a pointer
// found resting on the page ends.
import { describe, expect, it } from "vitest";
import { IDLE_RELOAD_MS, SHOWN_GRACE_MS, Unseen } from "../../../src/core/app/unseen";

const T = 1_700_000_000_000;

function made(rests: () => boolean = () => false): { unseen: Unseen; at: (ms: number) => void } {
  let now = T;
  return { unseen: new Unseen(() => now, rests), at: (ms) => { now = T + ms; } };
}

describe("whether John cannot have a pointer on the page (2026-12-03)", () => {
  // A page that was loaded in front has only just been drawn: it has the same moment as one shown again, in which
  // a page loaded from a worker's kept index, an earlier build's, may still be loaded anew.
  it("aPageLoadedInFrontHasTheMomentOfOneShownAgain", () => {
    const { unseen, at } = made();
    // Until its start says how it was loaded, a page counts as hidden: nothing of it has been drawn.
    expect(unseen.now()).toBe(true);
    unseen.began(true);
    expect(unseen.now()).toBe(true);
    at(SHOWN_GRACE_MS - 1);
    expect(unseen.now()).toBe(true);
    at(SHOWN_GRACE_MS);
    expect(unseen.now()).toBe(false);
  });

  it("anInputOrARestingPointerEndsTheMomentAfterALoadToo", () => {
    const touched = made();
    touched.unseen.began(true); touched.unseen.input();
    expect(touched.unseen.now()).toBe(false);
    const rested = made(() => true);
    rested.unseen.began(true);
    expect(rested.unseen.now()).toBe(false);
  });

  it("aPageLoadedHiddenIsUnseenUntilItIsShown", () => {
    const { unseen } = made();
    unseen.began(false);
    expect(unseen.now()).toBe(true);
  });

  it("aHiddenPageIsUnseenHoweverLongAndWhateverInputItIsTold", () => {
    const { unseen, at } = made(() => true);
    unseen.began(true); unseen.setVisible(false);
    at(86_400_000); unseen.input();
    expect(unseen.now()).toBe(true);
  });

  it("aPageShownAgainIsUnseenForAMomentAndNoLonger", () => {
    const { unseen, at } = made();
    unseen.began(true); unseen.setVisible(false); at(60_000); unseen.setVisible(true);
    expect(unseen.now()).toBe(true);
    at(60_000 + SHOWN_GRACE_MS - 1);
    expect(unseen.now()).toBe(true);
    at(60_000 + SHOWN_GRACE_MS);
    expect(unseen.now()).toBe(false);
    // And not again once the moment is over, though the clock goes back into it.
    at(60_000 + 1);
    expect(unseen.now()).toBe(false);
  });

  it("hisFirstInputEndsTheMomentAtOnce", () => {
    const { unseen, at } = made();
    unseen.began(true); unseen.setVisible(false); unseen.setVisible(true);
    at(1); unseen.input();
    expect(unseen.now()).toBe(false);
  });

  it("aPointerFoundRestingOnThePageEndsTheMoment", () => {
    let rests = true;
    const { unseen } = made(() => rests);
    unseen.began(true); unseen.setVisible(false); unseen.setVisible(true);
    expect(unseen.now()).toBe(false);
    // Found once, the moment is over for good: a pointer that left since changes nothing.
    rests = false;
    expect(unseen.now()).toBe(false);
  });

  it("aClockSetBackSinceTheShowingEndsTheMoment", () => {
    const { unseen, at } = made();
    unseen.began(true); unseen.setVisible(false); unseen.setVisible(true);
    at(-5);
    expect(unseen.now()).toBe(false);
  });

  it("toldAgainWhatItWasToldLastChangesNothing", () => {
    const { unseen, at } = made();
    unseen.began(true); unseen.input();
    // Shown while shown is no showing again, and begins no moment.
    unseen.setVisible(true);
    expect(unseen.now()).toBe(false);
    unseen.setVisible(false); unseen.setVisible(true); at(SHOWN_GRACE_MS - 1); unseen.setVisible(true);
    expect(unseen.now()).toBe(true);
    at(SHOWN_GRACE_MS);
    expect(unseen.now()).toBe(false);
  });

  it("the moment is a second", () => {
    expect(SHOWN_GRACE_MS).toBe(1_000);
  });
});

// J209, John's choice of 2026-12-09: a tab that is shown reloads itself for
// a new version once he has given it no input for two minutes. A fix that
// was served that day never reached the tab he had in front, which reloaded
// for nothing by itself while it was shown. The time is counted from his
// last input, and from the page's load and its last showing where those
// are later.
describe("a page that is shown and that he has left alone (J209, 2026-12-09)", () => {
  // A page loaded in front, past the moment after its load, at `at(0)`.
  function shown(rests: () => boolean = () => false): { unseen: Unseen; at: (ms: number) => void } {
    const page = made(rests);
    page.unseen.began(true);
    return page;
  }

  it("aShownPageLeftAloneForLessThanTwoMinutesMayNotBeDrawnAnew", () => {
    const { unseen, at } = shown();
    for (const ms of [SHOWN_GRACE_MS, 60_000, IDLE_RELOAD_MS - 1]) {
      at(ms);
      expect(unseen.now(), String(ms)).toBe(false);
    }
  });

  it("aShownPageLeftAloneForTwoMinutesMay", () => {
    const { unseen, at } = shown();
    at(IDLE_RELOAD_MS);
    expect(unseen.now()).toBe(true);
    at(10 * IDLE_RELOAD_MS);
    expect(unseen.now()).toBe(true);
    expect(IDLE_RELOAD_MS).toBe(120_000);
  });

  it("anInputAtOneFiftyNineBeginsTheTimeAnew", () => {
    const { unseen, at } = shown();
    at(IDLE_RELOAD_MS - 1_000); unseen.input();
    at(IDLE_RELOAD_MS);
    expect(unseen.now()).toBe(false);
    at(2 * IDLE_RELOAD_MS - 1_001);
    expect(unseen.now()).toBe(false);
    at(2 * IDLE_RELOAD_MS - 1_000);
    expect(unseen.now()).toBe(true);
    // And an input of a page that was left alone ends it at once.
    unseen.input();
    expect(unseen.now()).toBe(false);
  });

  it("aShowingBeginsTheTimeAnewSoThatAPageHeCameBackToHasTheMomentAfterItAndNoMore", () => {
    const { unseen, at } = shown();
    // Hidden for an hour, with no input of his in it, and shown again.
    at(1_000); unseen.setVisible(false); at(3_600_000); unseen.setVisible(true);
    expect(unseen.now()).toBe(true);
    at(3_600_000 + SHOWN_GRACE_MS);
    expect(unseen.now()).toBe(false);
    at(3_600_000 + IDLE_RELOAD_MS - 1);
    expect(unseen.now()).toBe(false);
    at(3_600_000 + IDLE_RELOAD_MS);
    expect(unseen.now()).toBe(true);
  });

  it("aPointerThatRestsOnThePageIsNoInputAndKeepsNothingHere", () => {
    const { unseen, at } = shown(() => true);
    expect(unseen.now()).toBe(false);
    at(IDLE_RELOAD_MS);
    expect(unseen.now()).toBe(true);
  });

  it("aClockSetBackSinceHeWasLastAtThePageBeginsTheTimeAnew", () => {
    const { unseen, at } = shown();
    at(100_000); unseen.input();
    at(50_000);
    expect(unseen.now()).toBe(false);
    at(50_000 + IDLE_RELOAD_MS - 1);
    expect(unseen.now()).toBe(false);
    at(50_000 + IDLE_RELOAD_MS);
    expect(unseen.now()).toBe(true);
  });

  it("theTimeAtWhichAShownPageWillHaveBeenLeftAloneFollowsHisInputsAndAHiddenPageHasNone", () => {
    const { unseen, at } = shown();
    expect(unseen.aloneAt()).toBe(T + IDLE_RELOAD_MS);
    at(30_000); unseen.input();
    expect(unseen.aloneAt()).toBe(T + 30_000 + IDLE_RELOAD_MS);
    unseen.setVisible(false);
    expect(unseen.aloneAt()).toBeNull();
    at(90_000); unseen.setVisible(true);
    expect(unseen.aloneAt()).toBe(T + 90_000 + IDLE_RELOAD_MS);
  });
});
