// The one navigation (the look-and-feel addendum, 3.1): the same tree in
// every layout, five anchors in the roots' order, the brand above them, and a
// count beside the entry it describes, read with its unit and gone at zero.
// How it is laid out at each width is the sheet's, and test/policy/sheets.test.ts's.
import { describe, expect, it } from "vitest";
import { NAV, rootStep } from "../../src/core/app/nav";
import { cleanHistoryState, pushRoute } from "../../src/core/app/routes";
import type { HistoryPort, HistoryState } from "../../src/core/app/routes";
import { NoticeBoard } from "../../src/core/notice";
import { Frame } from "../../src/ui/Frame";
import { Nav, NavToggle } from "../../src/ui/Nav";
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

  // W7's Task 19: an entry of the navigation pressed for the root that is
  // shown already, while a side screen stands on it, a session's detail, a
  // steward's, a topic or a pane, goes to that root's own list by a new
  // entry at the root's path, as a press from another root does: Back then
  // returns to the side screen. Before, such a press did nothing.
  const SIDE_SCREENS: readonly HistoryState[] = [{ v: 1, session_id: "48d63b54-1793914207", view: "session" }, { v: 1, session_id: "48d63b54-1793914207", view: "pane" },
    { v: 1, item_id: "qna:2b3b5c56de32", session_id: "48d63b54-1793914207", view: "pane" }, { v: 1, steward: "nix-steward" }, { v: 1, topic: "nix-config" }];

  it("theRootsOwnEntryFromASideScreenIsANewEntryAtTheRoot", () => {
    for (const state of SIDE_SCREENS) {
      const entry = cleanHistoryState(state);
      expect(entry, "the state is one an entry keeps").toStrictEqual(state);
      // The Fleet's list under a row's screen, and the stream under a session's screen beside it.
      for (const root of ["fleet", "stream"] as const) expect(rootStep(root, root, entry), root + " " + JSON.stringify(state)).toEqual({ entry: true });
    }
    // The entry written is the root's path with a state that holds nothing, so that the list is what stands there.
    const calls: unknown[][] = [];
    const history: HistoryPort = { state: SIDE_SCREENS[0], pushState: (...args) => void calls.push(["push", ...args]), replaceState: (...args) => void calls.push(["replace", ...args]) };
    if (rootStep("fleet", "fleet", cleanHistoryState(history.state)).entry) pushRoute(history, { name: "fleet" });
    expect(calls).toStrictEqual([["push", { v: 1 }, "", "/fleet"]]);
    // From another root, and from an item's route or the pairing's, a press is a new entry as it always was, whatever the entry in front holds.
    for (const entry of [cleanHistoryState(null), ...SIDE_SCREENS]) {
      for (const shown of ["stream", "history", "fleet", "health", "settings", "item", "pair"] as const)
        for (const { root } of NAV) if (shown !== root) expect(rootStep(shown, root, entry), shown + " to " + root).toEqual({ entry: true });
    }
  });

  it("theRootsOwnEntryFromTheRootItselfWritesNone", () => {
    for (const { root } of NAV) {
      // The root itself: the entry holds nothing, or a screen's own number.
      for (const state of [{ v: 1 }, { v: 1, scroll: 120 }] as const) expect(rootStep(root, root, state), root + " " + JSON.stringify(state)).toEqual({ entry: false });
      // A state of no screen pushed over another (pushedOver of core/app/routes.ts): an item's id alone, and a session's with no word for its screen.
      for (const state of [{ v: 1, item_id: "qna:2b3b5c56de32" }, { v: 1, session_id: "48d63b54-1793914207" }] as const)
        expect(rootStep(root, root, state), root + " " + JSON.stringify(state)).toEqual({ entry: false });
    }
  });

  // The fix wave's Task 54 (the whole-branch review's C13): the rule is the
  // routes' own sign of a screen pushed over another (pushedOver), and no
  // longer the side screens' alone. So the router review over Health, which
  // is no side screen, is left by Health's own entry as a row's screen on
  // the Fleet is by the Fleet's (held whole by test/core/app/nav.test.ts);
  // and a state that carries the client's word for a screen with no session
  // beside it, which the page never writes, is judged by its word too.
  it("theRootsOwnEntryIsJudgedByTheRoutesOwnSignOfAPushedScreen", () => {
    expect(rootStep("health", "health", { v: 1, view: "review" })).toEqual({ entry: true });
    for (const { root } of NAV)
      for (const state of [{ v: 1, view: "pane" }, { v: 1, view: "session" }, { v: 1, view: "review" }] as const)
        expect(rootStep(root, root, state), root + " " + JSON.stringify(state)).toEqual({ entry: true });
  });

  // The coordinator's ruling 1: the frame draws no entry any more, in any
  // layout, and the app draws the one navigation before everything else.
  it("theFrameDrawsNoEntryAndTheAppDrawsTheNavFirst", () => {
    // The notice board shows nothing here: its line is in the list all the same, with nothing in it.
    const clock = new TestClock();
    const notices = new NoticeBoard({ setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
    // The freshness line is the app's to hand over, and none is handed here.
    for (const layout of ["one", "two", "three"] as const) {
      const frame = expand(Frame({ notices, layout, route: { name: "fleet" }, freshness: null }));
      expect(all(frame, (e) => e.tag === "a" || e.tag === "nav"), layout).toEqual([]);
      expect(all(frame, (e) => String(e.props["data-testid"]).startsWith("nav-")), layout).toEqual([]);
    }
    // A pane is its bar and its scroller (test/ui/look.test.ts): the
    // sidebar's hold nothing, and the list's nothing but the root's heading
    // in its bar.
    const three = expand(Frame({ notices, layout: "three", route: { name: "fleet" }, freshness: null }));
    expect((byTestId(three, "sidebar").children as El[]).map((part) => [part.props.class, part.children])).toEqual([["bar", []], ["scroll scroll--last", []]]);
    const list = byTestId(expand(Frame({ notices, layout: "two", route: { name: "fleet" }, freshness: null })), "list");
    expect((list.children as El[]).map((part) => [part.props.class, textOf(part)])).toEqual([["bar", "Fleet"], ["scroll scroll--last", ""]]);
    for (const part of list.children.slice(1) as El[]) expect(part.children, String(part.props.class)).toEqual([]);
    expect(readText("src/ui/Frame.tsx")).not.toContain("nav-");
    const shell = readText("src/ui/App.tsx");
    const root = shell.indexOf('data-testid="app"');
    expect(root).toBeGreaterThan(-1);
    expect(shell.slice(root)).toMatch(/^[^\n]*>\n\s*\{framed && <Nav /);
  });
});

// J102 (the owner's ruling of 2026-12-02): one control at the head of the
// list hides the navigation at the page's side and shows it again. The
// choice and its keeping are core's (navPane.ts, with its tests); how the
// root without the navigation is laid out is the sheet's
// (theNavigationHiddenGivesItsColumnToTheListAndTheDetailFrom700 of
// test/policy/sheets.test.ts); and a browser holds the whole of it
// (theNavigationIsHiddenShownAndRememberedFromTheListsHead of
// e2e/navpane.spec.ts). Here: the control, where the frame puts it, and
// what the root says.
describe("the navigation's control (J102)", () => {
  const notices = new NoticeBoard(new TestClock(0));

  it("theControlIsAnIconButtonUnderItsNameThatSaysWhichWayTheChoiceStands", () => {
    const turned: number[] = [];
    const [shown] = expand(NavToggle({ shown: true, onToggle: () => turned.push(1) })) as [El];
    expect([shown.tag, shown.props["data-testid"], shown.props["aria-label"], shown.props["aria-pressed"]]).toEqual(["button", "nav-toggle", "Sidebar", "true"]);
    expect(all([shown], (e) => e.props["data-icon"] === "sidebar")).toHaveLength(1);
    (shown.props.onClick as (event: unknown) => void)({ detail: 1 });
    expect(turned).toEqual([1]);
    const [hidden] = expand(NavToggle({ shown: false, onToggle: () => undefined })) as [El];
    expect(hidden.props["aria-pressed"]).toBe("false");
  });

  it("theFramePutsItAtTheEndOfTheListsBarBesideTheHeadingOnEveryRouteFrom700", () => {
    const toggle = NavToggle({ shown: true, onToggle: () => undefined });
    for (const layout of ["two", "three"] as const) {
      for (const name of ["stream", "history", "fleet", "health", "settings"] as const) {
        const drawn = expand(Frame({ notices, layout, route: { name }, freshness: null, navToggle: toggle })) as El[];
        const bar = all([byTestId(drawn, "list")], (e) => e.props.class === "bar")[0]!;
        // The heading says which root is shown, and the control stands after it, among the bar's actions.
        expect(bar.children.map((child) => (child as El).props.class), layout + " " + name).toEqual(["root-title", "bar-actions"]);
        expect(all([bar], (e) => e.props["data-testid"] === "nav-toggle"), layout + " " + name).toHaveLength(1);
        expect(all(drawn, (e) => e.props["data-testid"] === "nav-toggle"), "one control in the page").toHaveLength(1);
      }
    }
    // The list's heading carries the stream's count, so the head says which section is shown and how much of it waits, with the navigation hidden or not.
    const stream = expand(Frame({ notices, layout: "two", route: { name: "stream" }, freshness: null, navToggle: toggle, streamTitle: "Inbox 4 \u00B7 2 on clio" })) as El[];
    expect(textOf(byTestId(stream, "stream-title"))).toBe("Inbox 4 \u00B7 2 on clio");
    // With none handed in, as in one column, the bar is the heading alone.
    const one = expand(Frame({ notices, layout: "one", route: { name: "stream" }, freshness: null })) as El[];
    expect(all(one, (e) => e.props["data-testid"] === "nav-toggle" || e.props.class === "bar-actions")).toEqual([]);
  });

  it("theRootOffersItFrom700SaysTheChoiceAndReadsItBeforeTheMount", () => {
    const shell = readText("src/ui/App.tsx"), start = readText("src/main.tsx");
    expect(shell).toContain("const turnNav = (): void => nav.turn(layout.value);");
    expect(shell).toContain("const navHidden = navHiddenIn(layout.value, signalOf(nav.hidden).value);");
    expect(shell).toContain("const navToggle = framed && navChoiceOffered(layout.value)\n    && <NavToggle shown={!navHidden} onToggle={turnNav} />;");
    expect(shell).toContain('data-nav={framed && navHidden ? "hidden" : undefined}');
    // The navigation is the one tree in every layout still: hidden, it is in the page and the sheet does not draw it.
    expect(shell).toContain("{framed && <Nav current={rootOf(shown)}");
    // Read once, with the theme, before anything is drawn; and from the page's own database, since no source may use the browser's synchronous storage.
    expect(start.indexOf("await nav.start();")).toBeGreaterThan(start.indexOf("await theme.start();"));
    expect(start.indexOf("await nav.start();")).toBeLessThan(start.indexOf("render(<App "));
    expect(start).toContain("const nav = new NavPane({ read: () => navHiddenKept(db), keep: (hidden) => keepNavHidden(db, hidden) });");
  });
});

// A pairing that completes shows the inbox (the parity pass's Task 60). The
// route `/pair` is no root's and the frame draws no list at it, so a page
// that stayed there once it was paired stood under the navigation with its
// list empty. What the completion comes to is core's (replaceWhenPaired of
// routes.ts, with its tests); here, that the root asks it at the moment the
// pairing flow says `paired`, of the route as it stands then, at no other
// step, and stands at the route it is given; and that it reads the step
// once as it begins to listen, for a pairing that completed before the
// root's first effect ran. A browser holds the whole of it
// (aPairingThatCompletesShowsTheStreamInThePairingsEntry of e2e/pair.spec.ts).
describe("the root at a pairing's completion", () => {
  it("theRootAsksCoreAtTheStepPairedAndStandsWhereItSays", () => {
    const shell = readText("src/ui/App.tsx");
    expect(shell).toContain("  useEffect(() => {\n"
      + "    const taken = (step: PairingStep): void => {\n"
      + "      if (step.name !== \"paired\") return;\n"
      + "      const to = replaceWhenPaired(history, route.value);\n"
      + "      if (to !== null) stand(to, false);\n"
      + "    };\n"
      + "    taken(app.pairing.step.get());\n"
      + "    return app.pairing.step.subscribe(taken);\n"
      + "  }, [app]);");
    // The one place that asks it, and the one listener of the step that the root keeps.
    expect(shell.match(/replaceWhenPaired\(/g)).toHaveLength(1);
    expect(shell.match(/app\.pairing\.step\.subscribe\(/g)).toHaveLength(1);
  });
});
