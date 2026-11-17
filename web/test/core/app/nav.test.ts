// The navigation's rules (the look-and-feel addendum, 3.1 and 14): the five
// roots in their order with the contracts' labels, which root a route is of,
// the count each entry carries, when the focus goes to a root's heading, and
// the one count that the title and the Inbox entry both carry.
import { describe, expect, it } from "vitest";
import { badges, focusesHeading, NAV, rootOf, titleCount } from "../../../src/core/app/nav";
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
});
