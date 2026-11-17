// The frame's own parts (the look-and-feel addendum, 3.2, 4.10, 4.15 and 11):
// the root heading, each pane as a bar over its one scroller, the freshness
// line with its dot, and the cover; and the button (4.1), which every later
// screen's controls are. Each is a function of its props that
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
import { Button } from "../../src/ui/look/Button";
import { RootHeading } from "../../src/ui/look/RootHeading";
import { PairFailed } from "../../src/ui/pair/PairScreen";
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

// The line of a pairing that failed on a paired page, as the app hands it to the frame.
const FAILED = "Pairing failed: codes differ";
function failedFrame(layout: Layout, route: Route): El[] {
  return expand(Frame({ app, layout, route, freshness: line, failed: h(PairFailed, { line: FAILED }) })) as El[];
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

describe("a button (4.1)", () => {
  it("aButtonIsOneRealButtonWithItsStateInAttributes", () => {
    const [plain] = expand(Button({ children: "Reply" })) as [El];
    expect([plain.tag, plain.props, textOf(plain)]).toEqual(["button", { type: "button", class: "btn" }, "Reply"]);
    const [busy] = expand(Button({ variants: ["primary"], busy: true, testid: "send", children: "Send" })) as [El];
    expect(busy.props).toEqual({ type: "button", class: "btn btn--primary", disabled: true, "aria-busy": "true", "data-testid": "send" });
    const [pressed] = expand(Button({ pressed: false, children: "Dark" })) as [El];
    expect(pressed.props["aria-pressed"]).toBe("false");
    const [armed] = expand(Button({ variants: ["danger"], armed: true, data: { key: "1", recommended: "false" }, children: "Yes, allow once" })) as [El];
    expect(armed.props).toEqual({ type: "button", class: "btn btn--danger", "data-armed": "true", "data-key": "1", "data-recommended": "false" });
    const [icon] = expand(Button({ variants: ["icon", "quiet"], icon: "close", name: "Close" })) as [El];
    expect([icon.props.class, icon.props["aria-label"], (icon.children[0] as El).props["data-icon"], icon.children.length]).toEqual(["btn btn--icon btn--quiet", "Close", "close", 1]);
    expect(() => Button({ variants: ["icon"], icon: "close" })).toThrow("icon button without a name");
    expect(readText("src/ui/look/Button.tsx")).not.toMatch(/useState|useEffect|useRef|style=/);
  });

  // The icon is before the label, the label is one span, and each other attribute is there only when it applies.
  it("aButtonsIconIsBeforeItsLabelAndEachAttributeIsThereOnlyWhenItApplies", () => {
    const press = (): void => undefined;
    const [more] = expand(Button({ type: "submit", icon: "disclose", expanded: true, describedBy: "why", onClick: press, children: ["More", " ", "options"] })) as [El];
    expect(more.props).toEqual({ type: "submit", class: "btn", "aria-expanded": "true", "aria-describedby": "why", onClick: press });
    expect((more.children as El[]).map((child) => [child.tag, child.props.class, child.props["data-icon"], textOf(child)])).toEqual([
      ["svg", "icon", "disclose", ""], ["span", "btn-label", undefined, "More options"]]);
    const [shut] = expand(Button({ expanded: false, pressed: true, children: "More" })) as [El];
    expect(shut.props).toEqual({ type: "button", class: "btn", "aria-expanded": "false", "aria-pressed": "true" });
    // Disabled without a write under way is not busy; and what is given as false is as what is not given.
    const [off] = expand(Button({ disabled: true, busy: false, armed: false, children: "Send" })) as [El];
    expect(off.props).toEqual({ type: "button", class: "btn", disabled: true });
    const [on] = expand(Button({ variants: [], disabled: false, children: "Send" })) as [El];
    expect(on.props).toEqual({ type: "button", class: "btn" });
    // A button with nothing to say has no label's span; and a name beside a label is kept.
    expect((expand(Button({ icon: "close", name: "Close", children: null }))[0] as El).children).toHaveLength(1);
    const [named] = expand(Button({ variants: ["icon"], name: "Close", children: "x" })) as [El];
    expect([named.props["aria-label"], textOf(named)]).toEqual(["Close", "x"]);
    // An empty name is no name.
    expect(() => Button({ variants: ["quiet", "icon"], icon: "close", name: "" })).toThrow("icon button without a name");
  });

  // What `data` gives is an attribute whose name begins `data-`, whatever its
  // key: no key of it reaches the button as an address, a handler or a state
  // of the button's own, and the button's own state stands over a key of the same name.
  it("everyMemberOfDataIsADataAttributeAndNothingElse", () => {
    const [button] = expand(Button({ data: { href: "h", style: "s", onclick: "c", disabled: "d", class: "k", type: "t" }, children: "Reply" })) as [El];
    expect(button.props).toEqual({
      type: "button", class: "btn", "data-href": "h", "data-style": "s", "data-onclick": "c", "data-disabled": "d", "data-class": "k", "data-type": "t",
    });
    const [own] = expand(Button({ armed: true, testid: "option", data: { armed: "false", testid: "other" }, children: "Yes" })) as [El];
    expect(own.props).toEqual({ type: "button", class: "btn", "data-armed": "true", "data-testid": "option" });
    const [unarmed] = expand(Button({ data: { armed: "true" }, children: "Yes" })) as [El];
    expect(unarmed.props).toEqual({ type: "button", class: "btn" });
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

  // A pairing that failed on a paired page says so in a line John must read.
  // The root is a grid whose every place is taken, by the navigation and the
  // panes: a line that were the root's own child would be put in a row of its
  // own under the navigation, in the home indicator's zone on a phone. So the
  // line is a pinned part of the list pane, and of the one pane under 700:
  // inside a column, over its scroller, and so over the navigation at the foot.
  it("aFailedPairingsLineIsPinnedInTheListPaneOverItsScroller", () => {
    const WITH = ["bar", "freshness", "failed", "scroll scroll--last"], WITHOUT = ["bar", "scroll scroll--last"];
    expect(failedFrame("three", { name: "fleet" }).map(parts)).toEqual([WITHOUT, WITH, WITHOUT]);
    expect(failedFrame("two", { name: "fleet" }).map(parts)).toEqual([WITH, WITHOUT]);
    // In one column the one pane has it, whichever pane the route's is.
    for (const route of [{ name: "fleet" }, { name: "stream" }, { name: "health" }, { name: "settings" }, { name: "item", tag: "t-1" }] as const)
      expect(failedFrame("one", route).map(parts), route.name).toEqual([WITH]);

    for (const layout of ["one", "two", "three"] as const) {
      for (const route of [{ name: "fleet" }, { name: "settings" }] as const) {
        const drawn = failedFrame(layout, route);
        // Every child of the root that the frame draws is a pane: the line is none of them.
        expect(drawn.map((pane) => String(pane.props.class).split(" ")[0]), layout).toEqual(drawn.map(() => "col"));
        // The line is drawn once, as the pairing screens draw it, and a reader hears it.
        const alert = byTestId(drawn, "pair-failed");
        expect([alert.tag, alert.props.class, alert.props.role, textOf(alert)], layout).toEqual(["p", "failed", "alert", FAILED]);
        // Its pane is the list, or the one pane there is; and it is the pane's own child, not a thing that scrolls away.
        const pane = layout === "one" ? drawn[0]! : byTestId(drawn, "list");
        expect(pane.children.indexOf(alert), layout + " " + route.name).toBe(2);
        expect(all(all(drawn, (el) => String(el.props.class).split(" ").includes("scroll")), (el) => el === alert), layout).toEqual([]);
      }
    }

    // With no failure the app hands the frame nothing, and no pane gains a part.
    for (const nothing of [false, null, undefined]) {
      const drawn = expand(Frame({ app, layout: "three", route: { name: "fleet" }, freshness: line, failed: nothing })) as El[];
      expect(drawn.map(parts), String(nothing)).toEqual([WITHOUT, ["bar", "freshness", "scroll scroll--last"], WITHOUT]);
    }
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

  // A failed pairing's line on a paired page is the frame's to place, inside a
  // pane: the root draws no such line among its own children, where the grid
  // would put it under the navigation.
  it("theFailedPairingsLineIsHandedToTheFrame", () => {
    expect(shell).toContain("failed={failed}");
    expect(shell.match(/<PairFailed /g)).toHaveLength(1);
    const drawn = shell.slice(shell.indexOf('<div class="app" '));
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn).not.toContain("<PairFailed");
    expect(drawn).toContain("failed={failed}");
  });

  // The freshness line is the frame's on a paired page, and stands over the pairing screens otherwise: once, wherever it is.
  it("theFreshnessLineIsHandedToTheFrame", () => {
    expect(shell).toContain("freshness={freshness}");
    expect(shell.match(/<FreshnessLine /g)).toHaveLength(1);
  });
});
