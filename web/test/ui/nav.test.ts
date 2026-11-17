// The one navigation (the look-and-feel addendum, 3.1): the same tree in
// every layout, five anchors in the roots' order, the brand above them, and a
// count beside the entry it describes, read with its unit and gone at zero.
// How it is laid out at each width is the sheet's, and test/policy/sheets.test.ts's.
import { describe, expect, it } from "vitest";
import type { InboxApp } from "../../src/core/app/inboxApp";
import type { ThemeController } from "../../src/core/app/theme";
import { NoticeBoard } from "../../src/core/notice";
import { Frame } from "../../src/ui/Frame";
import { Nav } from "../../src/ui/Nav";
import { TestClock } from "../support/clock";
import { readText } from "../support/node";
import { all, byTestId, expand, textOf } from "../support/vnode";
import type { El } from "../support/vnode";

const tree = expand(Nav({ current: "stream", badges: { stream: 9, history: 0, fleet: 0, health: 2, settings: 0 }, onGo: () => {} }));

describe("the navigation", () => {
  it("oneNavOfFiveAnchorsWhateverTheLayout", () => {
    expect(all(tree, (e) => e.tag === "nav").map((e) => e.props.class)).toEqual(["nav"]);
    const anchors = all(tree, (e) => e.tag === "a");
    expect(anchors.map((a) => [a.props["data-testid"], a.props.href, textOf(a)])).toEqual([["nav-stream", "/stream", "Inbox"], ["nav-history", "/history", "Read"],
      ["nav-fleet", "/fleet", "Fleet"], ["nav-health", "/health", "Health"], ["nav-settings", "/settings", "Settings"]]);
    expect(anchors.map((a) => a.props["aria-current"])).toEqual(["page", undefined, undefined, undefined, undefined]);
    for (const a of anchors) expect(all([a], (e) => e.tag === "svg" && e.props["aria-hidden"] === "true")).toHaveLength(1);
    expect(Nav.length).toBe(1);                                    // props alone: no layout is handed to it
    expect(readText("src/ui/Nav.tsx")).toContain("href={routePath(");
  });

  it("aBadgeIsSpokenWithItsUnitAndGoneAtZero", () => {
    const inbox = byTestId(tree, "nav-badge-stream"), health = byTestId(tree, "nav-badge-health");
    expect([inbox.props.id, inbox.props["data-tone"], textOf(inbox)]).toEqual(["nav-badge-stream", "attention", "9 blocking or time-sensitive"]);
    expect([health.props["data-tone"], textOf(health)]).toEqual(["danger", "2 device alarms"]);
    expect(all([inbox], (e) => e.props.class === "vh").map(textOf)).toEqual([" blocking or time-sensitive"]);
    expect(byTestId(tree, "nav-stream").props["aria-describedby"]).toBe("nav-badge-stream");
    expect(all(tree, (e) => e.props.class === "badge")).toHaveLength(2);                 // none drawn empty
    expect(byTestId(tree, "nav-fleet").props["aria-describedby"]).toBeUndefined();
    expect(all([byTestId(tree, "nav-stream")], (e) => e.props.class === "badge")).toEqual([]);   // a sibling of the anchor, not in its name
  });

  it("theBrandIsTheMarkAndTheName", () => {
    const brand = byTestId(tree, "brand");
    expect([all([brand], (e) => e.props["data-icon"] === "mark").length, textOf(brand)]).toEqual([1, "Agent Inbox"]);
  });

  it("onThePairingRouteNoEntryIsCurrent", () => {
    const unrooted = expand(Nav({ current: null, badges: { stream: 0, history: 0, fleet: 0, health: 0, settings: 0 }, onGo: () => {} }));
    const anchors = all(unrooted, (e) => e.tag === "a");
    expect(anchors).toHaveLength(5);
    for (const a of anchors) expect(Object.keys(a.props), String(a.props["data-testid"])).not.toContain("aria-current");
    expect(all(unrooted, (e) => e.props.class === "badge")).toEqual([]);
  });

  // A click hands the entry's root and the event itself to the one function the app gave.
  it("aClickOnAnEntryGoesToItsRootWithTheEvent", () => {
    const gone: unknown[] = [];
    const clicked = expand(Nav({ current: null, badges: { stream: 0, history: 0, fleet: 0, health: 0, settings: 0 }, onGo: (root, event) => gone.push([root, event]) }));
    const event = { button: 0 };
    for (const id of ["nav-fleet", "nav-stream"]) (byTestId(clicked, id).props.onClick as (event: unknown) => void)(event);
    expect(gone.map((one) => (one as unknown[])[0])).toEqual(["fleet", "stream"]);
    expect(gone.map((one) => (one as unknown[])[1] === event)).toEqual([true, true]);
  });

  // The coordinator's ruling 1: the frame draws no entry any more, in any
  // layout, and the app draws the one navigation before everything else.
  it("theFrameDrawsNoEntryAndTheAppDrawsTheNavFirst", () => {
    // The frame reads nothing of the app, and nothing of the theme, but on Settings, which is not drawn here.
    const app = {} as unknown as InboxApp;
    const theme = {} as unknown as ThemeController;
    // The notice board shows nothing here: its line is in the list all the same, with nothing in it.
    const clock = new TestClock();
    const notices = new NoticeBoard({ setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
    // The freshness line is the app's to hand over, and none is handed here.
    for (const layout of ["one", "two", "three"] as const) {
      const frame = expand(Frame({ app, theme, notices, layout, route: { name: "fleet" }, freshness: null }));
      expect(all(frame, (e) => e.tag === "a" || e.tag === "nav"), layout).toEqual([]);
      expect(all(frame, (e) => String(e.props["data-testid"]).startsWith("nav-")), layout).toEqual([]);
    }
    // A pane is its bar and its scroller, and the list has the notice line
    // between them (test/ui/look.test.ts): the sidebar's hold nothing, and
    // the list's nothing but the root's heading in its bar.
    const three = expand(Frame({ app, theme, notices, layout: "three", route: { name: "fleet" }, freshness: null }));
    expect((byTestId(three, "sidebar").children as El[]).map((part) => [part.props.class, part.children])).toEqual([["bar", []], ["scroll scroll--last", []]]);
    const list = byTestId(expand(Frame({ app, theme, notices, layout: "two", route: { name: "fleet" }, freshness: null })), "list");
    expect((list.children as El[]).map((part) => [part.props.class, textOf(part)])).toEqual([["bar", "Fleet"], ["notice", ""], ["scroll scroll--last", ""]]);
    for (const part of list.children.slice(1) as El[]) expect(part.children, String(part.props.class)).toEqual([]);
    expect(readText("src/ui/Frame.tsx")).not.toContain("nav-");
    const shell = readText("src/ui/App.tsx");
    const root = shell.indexOf('data-testid="app"');
    expect(root).toBeGreaterThan(-1);
    expect(shell.slice(root)).toMatch(/^[^\n]*>\n\s*\{framed && <Nav /);
  });
});
