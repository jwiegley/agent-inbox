// Whether John cannot have a pointer on the page (his ruling of 2026-12-03;
// src/core/app/unseen.ts): while it is hidden, and in the moment after it
// was shown again, which his first input ends, a second ends, and a pointer
// found resting on the page ends.
import { describe, expect, it } from "vitest";
import { SHOWN_GRACE_MS, Unseen } from "../../../src/core/app/unseen";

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
