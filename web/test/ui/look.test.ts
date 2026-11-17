// The frame's own parts (the look-and-feel addendum, 3.2, 4.10, 4.15 and 11):
// the root heading, each pane as a bar over its one scroller, the freshness
// line with its dot, and the cover. Each is a function of its props that
// calls no hook, read through `expand`; the app's root keeps the page's
// listeners, so what it draws is read from its text. How they are laid out
// is the sheet's, and test/policy/sheets.test.ts's.
import { h } from "preact";
import { describe, expect, it } from "vitest";
import type { InboxApp } from "../../src/core/app/inboxApp";
import type { Layout } from "../../src/core/app/layout";
import type { Route } from "../../src/core/app/routes";
import { Cell } from "../../src/core/observe";
import { Frame } from "../../src/ui/Frame";
import { Freshness } from "../../src/ui/FreshnessLine";
import { RootHeading } from "../../src/ui/look/RootHeading";
import { readText } from "../support/node";
import { all, byTestId, expand, textOf } from "../support/vnode";
import type { El } from "../support/vnode";

// The freshness line as the app hands it to the frame. The real one keeps a clock, and a test has none.
const line = h("div", { "data-testid": "freshness" });

// The frame reads nothing of the app but on Settings: there, this device and what the browser says of its storage.
const app = {
  device: new Cell({ deviceId: "d-1", fingerprint: "ab".repeat(32), bundle: "b-1" }),
  persistent: new Cell<boolean | null>(null),
} as unknown as InboxApp;

function frame(layout: Layout, route: Route): El[] {
  return expand(Frame({ app, layout, route, freshness: line })) as El[];
}

// A pane's children as their classes, with the freshness line by its test id.
function parts(pane: El): unknown[] {
  return (pane.children as El[]).map((child) => child.props.class ?? child.props["data-testid"]);
}

describe("the root heading (11)", () => {
  it("aRootHeadingIsItsNameInTheTreatmentAndTheRestInItsOwnCase", () => {
    const [plain] = expand(RootHeading({ name: "Fleet" })) as [El];
    expect([plain.tag, plain.props.class, plain.props.id, plain.props.tabindex, plain.props["data-testid"], textOf(plain)]).toEqual(["h1", "root-title", "root-title", -1, "root-title", "Fleet"]);
    expect(plain.children).toHaveLength(1);
    const [counted] = expand(RootHeading({ name: "Inbox", rest: "44 \u00B7 11 on clio", testid: "stream-title" })) as [El];
    expect(textOf(counted)).toBe("Inbox 44 \u00B7 11 on clio");                     // W2-23's test of stream-title holds
    expect((counted.children as El[]).map((c) => c.props.class)).toEqual(["display", "root-title-rest"]);
    expect(textOf(counted.children[0]!)).toBe("Inbox");                              // capitals are CSS's: the text stays as lines.ts gives it
    expect((expand(RootHeading({ name: "Inbox", rest: "" }))[0] as El).children).toHaveLength(1);
  });

  // The heading is the one the navigation's focus rule looks for, under any test id; and no rest is no second span.
  it("aRootHeadingKeepsItsIdUnderAnotherTestIdAndDrawsNoRestForNull", () => {
    const [counted] = expand(RootHeading({ name: "Inbox", rest: "44", testid: "stream-title" })) as [El];
    expect([counted.props.id, counted.props["data-testid"], counted.props.tabindex]).toEqual(["root-title", "stream-title", -1]);
    expect(textOf(counted.children[1]!)).toBe(" 44");
    const [none] = expand(RootHeading({ name: "Inbox", rest: null })) as [El];
    expect([none.children.length, textOf(none)]).toEqual([1, "Inbox"]);
  });
});

describe("the frame (3.2)", () => {
  it("eachPaneIsABarThenItsOneScrollerAndTheListHasTheFreshnessLineBetween", () => {
    const three = frame("three", { name: "fleet" });
    expect(three.map((pane) => [pane.tag, pane.props.class, pane.props["data-testid"]])).toEqual([
      ["section", "col col--side", "sidebar"], ["section", "col col--list", "list"], ["section", "col col--detail", "detail"]]);
    expect(three.map(parts)).toEqual([["bar", "scroll scroll--last"], ["bar", "freshness", "scroll scroll--last"], ["bar", "scroll scroll--last"]]);
    for (const pane of three) expect((pane.children as El[]).map((child) => child.tag).filter((tag) => tag !== "div"), String(pane.props["data-testid"])).toEqual(["header"]);

    const two = frame("two", { name: "fleet" });
    expect(two.map((pane) => [pane.props.class, pane.props["data-testid"]])).toEqual([["col col--list", "list"], ["col col--detail", "detail"]]);
    expect(two.map(parts)).toEqual([["bar", "freshness", "scroll scroll--last"], ["bar", "scroll scroll--last"]]);

    // In one column the one pane is the route's, and has the heading and the freshness line whichever it is.
    for (const [route, which] of [[{ name: "fleet" }, "list"], [{ name: "stream" }, "list"], [{ name: "health" }, "detail"], [{ name: "item", tag: "t-1" }, "detail"]] as const) {
      const one = frame("one", route);
      expect(one.map((pane) => [pane.props.class, pane.props["data-testid"]]), route.name).toEqual([["col col--" + which, which]]);
      expect(one.map(parts), route.name).toEqual([["bar", "freshness", "scroll scroll--last"]]);
    }
    // The line is the one the app handed over, and no pane has two scrollers.
    for (const drawn of [three, two, frame("one", { name: "fleet" })]) {
      expect(all(drawn, (el) => el.props["data-testid"] === "freshness")).toHaveLength(1);
      for (const pane of drawn) expect(all([pane], (el) => String(el.props.class).split(" ").includes("scroll"))).toHaveLength(1);
    }
    // No pane has the class of the pane as a log (4.14).
    expect(all([...three, ...two], (el) => String(el.props.class).split(" ").includes("pane"))).toEqual([]);
  });

  it("theListsBarHoldsTheRootsHeadingAndTheOthersAreEmpty", () => {
    for (const [route, label] of [[{ name: "stream" }, "Inbox"], [{ name: "history" }, "Read"], [{ name: "fleet" }, "Fleet"], [{ name: "health" }, "Health"],
      [{ name: "settings" }, "Settings"], [{ name: "item", tag: "t-1" }, "Inbox"]] as const) {
      for (const layout of ["one", "two", "three"] as const) {
        const drawn = frame(layout, route);
        const heading = byTestId(drawn, "root-title");
        expect([heading.tag, heading.props.id, textOf(heading)], route.name + " " + layout).toEqual(["h1", "root-title", label]);
        // The heading is in the bar of the list, or of the one pane there is.
        const bars = all(drawn, (el) => el.props.class === "bar");
        expect(bars.map((bar) => bar.children.length), route.name + " " + layout).toEqual(layout === "three" ? [0, 1, 0] : layout === "two" ? [1, 0] : [1]);
        if (layout !== "one") expect(all([byTestId(drawn, "list")], (el) => el === heading)).toHaveLength(1);
      }
    }
    // The pairing route is no root's: its bar holds no heading.
    for (const layout of ["one", "two", "three"] as const)
      expect(all(frame(layout, { name: "pair" }), (el) => el.tag === "h1"), layout).toEqual([]);
  });

  it("whatAPaneHoldsIsInsideItsScroller", () => {
    for (const layout of ["one", "two", "three"] as const) {
      const detail = byTestId(frame(layout, { name: "settings" }), "detail");
      const [scroller] = all([detail], (el) => el.props.class === "scroll scroll--last");
      expect(all([scroller!], (el) => el.props["data-testid"] === "this-device"), layout).toHaveLength(1);
      expect(all([detail], (el) => el.props["data-testid"] === "this-device"), layout).toHaveLength(1);
      // Off Settings every scroller is empty: the screens are the later plans'.
      for (const empty of all(frame(layout, { name: "fleet" }), (el) => el.props.class === "scroll scroll--last")) expect(empty.children, layout).toEqual([]);
    }
  });
});

describe("the freshness line (4.10)", () => {
  it("theLineIsADotHiddenFromAReaderAndItsWords", () => {
    const [live] = expand(Freshness({ state: "live", line: "Live \u00B7 4 s" })) as [El];
    expect([live.tag, live.props.class, live.props["data-testid"], live.props["data-state"], textOf(live)]).toEqual(["div", "freshness", "freshness", "live", "Live \u00B7 4 s"]);
    expect((live.children as El[]).map((child) => [child.tag, child.props.class, child.props["aria-hidden"], textOf(child)])).toEqual([
      ["span", "freshness-dot", "true", ""], ["span", "freshness-seg", undefined, "Live \u00B7 4 s"]]);
    // Every other state has the same two parts: the ring and the colour are the sheet's, and the word is the line's own.
    const [off] = expand(Freshness({ state: "offline", line: "Offline" })) as [El];
    expect([off.props["data-state"], textOf(off), off.children.length]).toEqual(["offline", "Offline", 2]);
  });

  // The line that ticks draws through the one above, with the words core/ gives it.
  it("theTickingLineDrawsTheSameParts", () => {
    const text = readText("src/ui/FreshnessLine.tsx");
    expect(text).toContain("<Freshness state={state} line={connectionSegment(state, connection, at.value, timeZone)} />");
  });
});

describe("the app's root (3.2, 4.15)", () => {
  const shell = readText("src/ui/App.tsx");

  it("theRootIsTheAppWithItsThreeAttributesAndCovered", () => {
    const root = /<div class="app" data-testid="app" [^\n]*>\n/.exec(shell)?.[0] ?? "";
    for (const attribute of ["data-phase={phase}", "data-layout={layout.value}", "data-route={shown}", 'data-covered={covered.value ? "true" : undefined}'])
      expect(root, attribute).toContain(attribute);
    // No class of the root says the layout: the widths are the media queries'.
    expect(shell).not.toContain("layout-");
  });

  it("theCoverIsTheRootsLastChildInEveryPhase", () => {
    // It stands under no condition, directly before the root's end.
    expect(shell).toMatch(/\n      <div class="cover" data-testid="cover" aria-hidden="true">\n        <Icon name="mark" size="nav" \/>\n      <\/div>\n    <\/div>\n  \);\n\}\n$/);
    expect(shell.match(/class="cover"/g)).toHaveLength(1);
  });

  it("theRootIsCoveredWhileThePageIsHidden", () => {
    expect(shell).toContain('useSignal(document.visibilityState === "hidden")');
    expect(shell).toMatch(/covered\.value = document\.visibilityState === "hidden";/);
    expect(shell).toContain('document.addEventListener("visibilitychange", ');
    expect(shell).toContain('document.removeEventListener("visibilitychange", ');
  });

  // The freshness line is the frame's on a paired page, and stands over the pairing screens otherwise: once, wherever it is.
  it("theFreshnessLineIsHandedToTheFrame", () => {
    expect(shell).toContain("freshness={freshness}");
    expect(shell.match(/<FreshnessLine /g)).toHaveLength(1);
  });
});
