// The navigation's rules (the look-and-feel addendum, 3.1 and 14): the five
// roots in their order with the contracts' labels, which root a route is of,
// the count each entry carries, when the focus goes to a root's heading, and
// the one count that the title and the Inbox entry both carry.
import { describe, expect, it } from "vitest";
import { badges, focusesHeading, NAV, plainClick, rootOf, titleCount } from "../../../src/core/app/nav";
import { readText } from "../../support/node";

describe("the navigation's rules", () => {
  it("theTitleCarriesTheBadgeCount", () => {
    expect(titleCount({ unread: 44, blocking: 12, rest: 32, badge: 9, check: 1, unreachable: { clio: 11 } })).toBe(9);     // not the 44 unread
    expect(titleCount(null)).toBeNull();
    expect(readText("src/ui/App.tsx")).toContain("pageTitle(titleCount(");
    expect(readText("src/ui/App.tsx")).not.toMatch(/pageTitle\([^)]*unread/);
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
});
