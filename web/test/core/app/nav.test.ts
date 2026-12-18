// The navigation's rules (the look-and-feel addendum, 3.1 and 14): the five
// roots in their order with the contracts' labels, which root a route is of,
// the count each entry carries, when the focus goes to a root's heading, and
// the one count that the title and the Inbox entry both carry; and what a
// root's own entry comes to under a screen pushed over that root.
import { describe, expect, it } from "vitest";
import { badges, carried, focusesHeading, listedCarried, NAV, plainClick, rootOf, rootStep, titleCount } from "../../../src/core/app/nav";
import { cleanHistoryState, pushedOver, pushRoute } from "../../../src/core/app/routes";
import type { HistoryPort } from "../../../src/core/app/routes";
import { readText } from "../../support/node";

describe("the navigation's rules", () => {
  it("theTitleCarriesTheBadgeCount", () => {
    expect(titleCount({ unread: 44, blocking: 12, rest: 32, badge: 9, check: 1, unreachable: { clio: 11 } })).toBe(9);     // not the 44 unread
    expect(titleCount(null)).toBeNull();
    // Since J126 (John's word of 2026-12-03: "If the inbox is empty, there should be ... no badge") the gateway's count titles a page that
    // has no session only; a paired page's title carries how many items its Inbox lists, and so does the Inbox's badge. Which number the
    // title carries is `carried`'s to say (the next case). That the Inbox's entry carries the rows listed under a pairing, and none where
    // nothing is listed though hera counts nine, is a browser's to show: theTitleTheBadgeAndTheCountsAgree of e2e/look.spec.ts, which
    // fails with `9 waiting` on the entry where the root gives it hera's count. Until audit 48 (finding 5) this case read the root's
    // text for it, `stream: streamListed ?? 0 }`.
  });

  // The one number the title and the tab's icon carry (J126, J228; `carried`), which the root asks for both: until the audit of
  // 2026-12-16 (finding 7) this was held by the text of src/ui/App.tsx. What the root then does with the two, the document's title
  // and the icon's link, is a browser's to show (e2e/tab-icon.spec.ts, e2e/last-row.spec.ts, e2e/look.spec.ts).
  it("theTitleAndTheTabsIconCarryOneNumberTheRowsListedUnderAPairingAndHerasCountWithNone", () => {
    const counts = { unread: 44, blocking: 12, rest: 32, badge: 9, check: 1, unreachable: { clio: 11 } };
    // Under a pairing: the rows the Inbox lists, whatever hera counts; not her 44 unread, and not her badge's 9.
    expect(carried(true, counts, 3, false)).toEqual({ title: "(3) Inbox", icon: 3 });
    expect(carried(true, counts, 120, false)).toEqual({ title: "(120) Inbox", icon: 120 });
    // Nothing listed, and a list not drawn yet: no count in the title, and the icon is given 0, which is the page's own icon.
    expect([carried(true, counts, 0, false), carried(true, counts, null, false), carried(true, null, null, false)])
      .toEqual([{ title: "Inbox", icon: 0 }, { title: "Inbox", icon: 0 }, { title: "Inbox", icon: 0 }]);
    // With no pairing in force: hera's badge count, and nothing before she has sent any; a count of rows is not read there.
    expect([carried(false, counts, null, false), carried(false, counts, 3, false), carried(false, null, 3, false)])
      .toEqual([{ title: "(9) Inbox", icon: 9 }, { title: "(9) Inbox", icon: 9 }, { title: "Inbox", icon: 0 }]);
    // A Positron item on screen changes the title's word and not the number, which the icon carries all the same.
    expect([carried(true, counts, 3, true), carried(false, counts, null, true), carried(true, null, 0, true)])
      .toEqual([{ title: "(3) Positron item", icon: 3 }, { title: "(9) Positron item", icon: 9 }, { title: "Positron item", icon: 0 }]);
    // In every case the icon's number is the one the title spells.
    for (const paired of [true, false]) for (const listed of [null, 0, 1, 7, 99, 100]) for (const held of [null, counts]) {
      const { title, icon } = carried(paired, held, listed, false);
      expect(title, JSON.stringify([paired, listed, held === null])).toBe(icon > 0 ? "(" + String(icon) + ") Inbox" : "Inbox");
    }
  });

  // The number of rows the root hands `carried` (John's report of 2026-12-17: no count on a tab in the background, and a row the moment
  // he pressed it): the count of a hidden page's listener while there is one, whatever the list holds, and the list's own otherwise.
  // When the session has such a count is its own to say (`hiddenListed`; test/core/notifyHere.test.ts).
  it("theRowsCarriedAreTheHiddenPagesCountWhileItHasOneAndTheListsOwnOtherwise", () => {
    const counts = { unread: 44, blocking: 12, rest: 32, badge: 9, check: 1, unreachable: { clio: 11 } };
    // No count of the hidden page's: the list's own, and none before the list is drawn.
    expect([listedCarried(null, 3), listedCarried(null, 0), listedCarried(null, null)]).toEqual([3, 0, null]);
    // A row came while the page was hidden, and a row left: the hidden page's count, above the list's and under it.
    expect([listedCarried(4, 3), listedCarried(2, 3), listedCarried(1, 0)]).toEqual([4, 2, 1]);
    // The last row left while it was hidden: none, which is a count too, and not the list's 3.
    expect(listedCarried(0, 3)).toBe(0);
    // And the title and the icon of it, as the root asks: a number and the page's own word.
    expect([carried(true, counts, listedCarried(4, 3), false), carried(true, counts, listedCarried(0, 3), false), carried(true, counts, listedCarried(2, 3), true)])
      .toEqual([{ title: "(4) Inbox", icon: 4 }, { title: "Inbox", icon: 0 }, { title: "(2) Positron item", icon: 2 }]);
    // With no pairing in force there is no list and no listener: hera's count, whatever is handed in the rows' place.
    expect(carried(false, counts, listedCarried(4, 3), false)).toEqual({ title: "(9) Inbox", icon: 9 });
  });

  it("theFiveRootsInTheirOrderWithC11sLabels", () => {
    expect(NAV.map((e) => [e.root, e.label, e.icon, e.testid])).toEqual([["stream", "Inbox", "nav-inbox", "nav-stream"], ["history", "Read", "nav-history", "nav-history"],
      ["fleet", "Fleet", "nav-fleet", "nav-fleet"], ["health", "Health", "nav-health", "nav-health"], ["settings", "Settings", "nav-settings", "nav-settings"]]);
  });

  it("anItemIsTheStreamsAndPairingIsNoRoots", () => {
    expect((["stream", "item", "history", "fleet", "health", "settings", "pair"] as const).map(rootOf)).toEqual(["stream", "stream", "history", "fleet", "health", "settings", null]);
  });

  it("theInboxCarriesTheBadgeCountAndHealthTheAlarms", () => {
    const counts = { unread: 44, blocking: 12, rest: 32, badge: 9, check: 1, unreachable: { clio: 11 } };
    expect(badges(counts, 2)).toEqual({ stream: 9, history: 0, fleet: 0, health: 2, settings: 0 });
    expect(badges(null, 0)).toEqual({ stream: 0, history: 0, fleet: 0, health: 0, settings: 0 });
  });

  it("focusGoesToTheHeadingOnlyAtSevenHundredOrWiderAndOnlyOnAChange", () => {
    expect([focusesHeading("one", "stream", "fleet"), focusesHeading("two", "stream", "fleet"), focusesHeading("three", "fleet", "fleet"), focusesHeading("two", null, "stream")])
      .toEqual([false, true, false, true]);
  });

  // A click on an anchor of the page's own, an entry of the navigation or
  // the freshness line: the page follows it, with no load, only where it is
  // the main button's with no key held; any other is the browser's own, a
  // new tab or a new window (the design, 7.8).
  it("aClickIsThePagesToFollowOnlyAsTheMainButtonsWithNoKeyHeld", () => {
    const plain = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };
    expect(plainClick(plain)).toBe(true);
    for (const other of [{ button: 1 }, { button: 2 }, { metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }])
      expect(plainClick({ ...plain, ...other }), JSON.stringify(other)).toBe(false);
    // The root asks it for each of its two anchors, and writes the rule out nowhere.
    const shell = readText("src/ui/App.tsx");
    expect(shell.match(/plainClick\(event\)/g)).toHaveLength(2);
    expect(shell).not.toMatch(/event\.button|event\.metaKey/);
  });

  // The whole-branch review's C13 (the fix wave's Task 54). A root's own
  // entry, pressed while a screen pushed over that root is in front, returns
  // to the root's own screen by a new entry at its path (W7's Task 19). The
  // rule read a side screen alone, a session's detail, a steward's, a topic
  // or a pane, and the router review, pushed over Health with the client's
  // word `review`, is none: Health's entry pressed under the review wrote
  // nothing and changed nothing. The rule is the routes' own sign of a
  // screen pushed over another (pushedOver), which the review's entry
  // carries as a row's screen on the Fleet does.
  it("healthsOwnEntryPressedUnderTheRouterReviewReturnsToHealth", () => {
    const review = cleanHistoryState({ v: 1, view: "review" });
    expect([review, pushedOver(review)]).toStrictEqual([{ v: 1, view: "review" }, true]);
    expect(rootStep("health", "health", review)).toEqual({ entry: true });
    // The entry written is Health's path with a state that holds nothing: Health's own screen is in front, and Back returns to the review.
    const calls: unknown[][] = [];
    const history: HistoryPort = { state: review, pushState: (...args) => void calls.push(["push", ...args]), replaceState: (...args) => void calls.push(["replace", ...args]) };
    if (rootStep("health", "health", cleanHistoryState(history.state)).entry) pushRoute(history, { name: "health" });
    expect(calls).toStrictEqual([["push", { v: 1 }, "", "/health"]]);
    // Health itself in front: no second entry, as on every root with nothing pushed over it.
    for (const { root } of NAV) expect(rootStep(root, root, cleanHistoryState(null)), root).toEqual({ entry: false });
    // Every screen pushed over a root is judged by that one sign, the Fleet's row's screens as before.
    for (const state of [{ v: 1, session_id: "48d63b54-1793914207", view: "session" }, { v: 1, session_id: "48d63b54-1793914207", view: "pane" }, { v: 1, steward: "nix-steward" },
      { v: 1, topic: "nix-config" }]) {
      const entry = cleanHistoryState(state);
      expect([pushedOver(entry), rootStep("fleet", "fleet", entry)], JSON.stringify(state)).toEqual([true, { entry: true }]);
    }
  });
});
