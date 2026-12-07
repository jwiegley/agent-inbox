// The frame's own parts (the look-and-feel addendum, 3.2, 4.10, 4.15 and 11):
// the root heading, each pane as a bar over its one scroller, the freshness
// line with its dot, and the cover; and the button (4.1), which every later
// screen's controls are; the theme's setting (2.2, 4.7); and the pairing
// screens and this device, drawn with the classes of the look (4.3 to 4.5);
// the notice line (4.9), which the frame places under the freshness line,
// and in a detail's one pane lays over the scroller;
// the anatomy of a sheet (4.6); and a time (5), which every later screen's
// times, ages and dates are.
// Each is a function of its props that calls no hook, read through `expand`;
// the app's root and the pairing screens keep listeners and refs, so what
// they draw is read from their text. How they are laid out is the sheet's,
// and test/policy/sheets.test.ts's.
import { h } from "preact";
import type { ComponentChildren } from "preact";
import { describe, expect, it } from "vitest";
import type { InboxApp } from "../../src/core/app/inboxApp";
import type { Layout } from "../../src/core/app/layout";
import type { Route } from "../../src/core/app/routes";
import { NoticeBoard } from "../../src/core/notice";
import { Cell } from "../../src/core/observe";
import type { Theme } from "../../src/core/store/settings";
import { freshnessParts, freshnessText } from "../../src/core/stream/freshness";
import type { Segment } from "../../src/core/stream/freshness";
import { Frame } from "../../src/ui/Frame";
import { Freshness } from "../../src/ui/FreshnessLine";
import { Button } from "../../src/ui/look/Button";
import { Notice } from "../../src/ui/look/Notice";
import { RootHeading } from "../../src/ui/look/RootHeading";
import { SheetShell } from "../../src/ui/look/SheetShell";
import { tapEnds, tapTaken } from "../../src/ui/look/tapEnds";
import { settleIn } from "../../src/ui/look/useSettled";
import { Time } from "../../src/ui/look/Time";
import { PairFailed } from "../../src/ui/pair/PairScreen";
import { ThemeSetting } from "../../src/ui/settings/ThemeSetting";
import { ThisDevice } from "../../src/ui/settings/ThisDevice";
import { flag } from "../../src/ui/side/SessionRow";
import { TestClock } from "../support/clock";
import { listFiles, readText } from "../support/node";
import { all, byTestId, expand, textOf } from "../support/vnode";
import type { El } from "../support/vnode";

// The freshness line as the app hands it to the frame. The real one keeps a clock, and a test has none.
const line = h("div", { "data-testid": "freshness" });

// A notice board over a clock of the test's own.
function boardOf(clock: TestClock = new TestClock()): NoticeBoard {
  return new NoticeBoard({ setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
}

// The board of a frame whose test does not turn on it: it shows nothing.
const notices = boardOf();

function frame(layout: Layout, route: Route): El[] {
  return expand(Frame({ notices, layout, route, freshness: line })) as El[];
}

// The line of a pairing that failed on a paired page, as the app hands it to the frame.
const FAILED = "Pairing failed: codes differ";
function failedFrame(layout: Layout, route: Route): El[] {
  return expand(Frame({ notices, layout, route, freshness: line, failed: h(PairFailed, { line: FAILED }) })) as El[];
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
    // A button whose write is under way, and that is out of reach for nothing else, says so besides (`data-writing`), by which the sheet draws it at
    // half strength only once the write has been under way for a while.
    expect(busy.props).toEqual({ type: "button", class: "btn btn--primary", disabled: true, "aria-busy": "true", "data-writing": "true", "data-testid": "send" });
    // A button that only waits its settle time is disabled and busy as one whose write is under way is, and says besides that it settles, by which the sheet
    // draws it as ready (John's word of 2026-12-02). One that is disabled for a reason of its own does not say so: it stays out of reach, and is drawn so.
    const [settling] = expand(Button({ variants: ["primary"], busy: "settling", testid: "option", children: "Strict" })) as [El];
    expect(settling.props).toEqual({ type: "button", class: "btn btn--primary", disabled: true, "aria-busy": "true", "data-settling": "true", "data-testid": "option" });
    const [out] = expand(Button({ disabled: true, busy: "settling", data: { settling: "no" }, children: "Chat" })) as [El];
    expect(out.props).toEqual({ type: "button", class: "btn", disabled: true, "aria-busy": "true" });
    // Nor does it say that it waits for a write, with one under way or with its bar only settling: it is drawn at half strength from its first
    // frame, where the sheet's wait would draw it ready for a moment and then dim it (seen by the flicker probe: a Chat that hera serves disabled,
    // on the item shown after an answer, at full strength at 41 ms and at half at 457 ms).
    for (const waits of [true, "settling"] as const)
      expect((expand(Button({ disabled: true, busy: waits, data: { writing: "no", settling: "no" }, children: "Chat" }))[0] as El).props, String(waits))
        .toEqual({ type: "button", class: "btn", disabled: true, "aria-busy": "true" });
    expect((expand(Button({ busy: "settling", children: "Chat" }))[0] as El).props["data-writing"]).toBeUndefined();
    const [ready] = expand(Button({ busy: false, data: { settling: "true" }, children: "Chat" })) as [El];
    expect(ready.props).toEqual({ type: "button", class: "btn" });
    const [pressed] = expand(Button({ pressed: false, children: "Dark" })) as [El];
    expect(pressed.props["aria-pressed"]).toBe("false");
    const [armed] = expand(Button({ variants: ["danger"], armed: true, data: { key: "1", recommended: "false" }, children: "Yes, allow once" })) as [El];
    expect(armed.props).toEqual({ type: "button", class: "btn btn--danger", "data-armed": "true", "data-key": "1", "data-recommended": "false" });
    const [icon] = expand(Button({ variants: ["icon", "quiet"], icon: "close", name: "Close" })) as [El];
    expect([icon.props.class, icon.props["aria-label"], (icon.children[0] as El).props["data-icon"], icon.children.length]).toEqual(["btn btn--icon btn--quiet", "Close", "close", 1]);
    // A square that holds an icon alone shows no word, so its name is also its title, which the browser shows a pointer that rests on it (audit 2,
    // row 11); a button that shows its label has none, a named one among them.
    expect(icon.props.title).toBe("Close");
    for (const worded of [Button({ name: "Close", children: "x" }), Button({ variants: ["quiet"], icon: "close", name: "Close", children: "Close" }), Button({ children: "Send" })])
      expect((expand(worded)[0] as El).props.title).toBeUndefined();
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
    // The frame's own detail pane ends in the foot band, after its scroller, always (theFootBandIsTheLastPartOfThePaneThatHasItAndHoldsTheNoticeAndTheStrip).
    expect(three.map(parts)).toEqual([["bar", "scroll scroll--last"], ["bar", "freshness", "scroll scroll--last"], ["bar", "scroll", "foot-band"]]);
    for (const pane of three) expect((pane.children as El[]).map((child) => child.tag).filter((tag) => tag !== "div"), String(pane.props["data-testid"])).toEqual(["header"]);

    const two = frame("two", { name: "fleet" });
    expect(two.map((pane) => [pane.props.class, pane.props["data-testid"]])).toEqual([["col col--list", "list"], ["col col--detail", "detail"]]);
    expect(two.map(parts)).toEqual([["bar", "freshness", "scroll scroll--last"], ["bar", "scroll", "foot-band"]]);

    // In one column the one pane is the route's, and has the heading, the freshness line and the foot band whichever it is: the
    // list's with the line as its own part, and a detail's with the line in its room and a part laid over the scroller
    // (inADetailsOnePaneTheFreshnessLineHasARoomAndAFailedPairingsLineIsLaidOverTheScroller). The notice is the band's.
    for (const [route, which] of [[{ name: "fleet" }, "list"], [{ name: "stream" }, "list"], [{ name: "health" }, "detail"], [{ name: "item", tag: "t-1" }, "detail"]] as const) {
      const one = frame("one", route);
      expect(one.map((pane) => [pane.props.class, pane.props["data-testid"]]), route.name).toEqual([["col col--" + which, which]]);
      expect(one.map(parts), route.name).toEqual([which === "detail" ? ["bar", "freshness-room", "laid-over", "scroll", "foot-band"] : ["bar", "freshness", "scroll", "foot-band"]]);
      expect(all(one, (el) => el.props["data-testid"] === "stream-line"), route.name).toHaveLength(1);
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
  // In a detail's one pane it stands in the part that is laid over the
  // scroller, and is not the pane's own child. It is no line that passes, and
  // is not in the foot band.
  it("aFailedPairingsLineIsPinnedInTheListPaneOverItsScroller", () => {
    const WITH = ["bar", "freshness", "quote failed", "scroll scroll--last"], WITHOUT = ["bar", "scroll scroll--last"];
    const ONE = ["bar", "freshness", "quote failed", "scroll", "foot-band"];
    // The frame's own detail pane has the freshness line's room, and the line stands after it, in the part laid over the scroller.
    const DETAIL = ["bar", "scroll", "foot-band"], WITH_ROOM = ["bar", "freshness-room", "laid-over", "scroll", "foot-band"];
    expect(failedFrame("three", { name: "fleet" }).map(parts)).toEqual([WITHOUT, WITH, DETAIL]);
    expect(failedFrame("two", { name: "fleet" }).map(parts)).toEqual([WITH, DETAIL]);
    // In one column the one pane has it, whichever pane the route's is.
    for (const route of [{ name: "fleet" }, { name: "stream" }, { name: "health" }, { name: "settings" }, { name: "item", tag: "t-1" }] as const)
      expect(failedFrame("one", route).map(parts), route.name).toEqual([route.name === "fleet" || route.name === "stream" ? ONE : WITH_ROOM]);

    for (const layout of ["one", "two", "three"] as const) {
      for (const route of [{ name: "fleet" }, { name: "settings" }] as const) {
        const drawn = failedFrame(layout, route);
        // Every child of the root that the frame draws is a pane: the line is none of them.
        expect(drawn.map((pane) => String(pane.props.class).split(" ")[0]), layout).toEqual(drawn.map(() => "col"));
        // The line is drawn once, as the pairing screens draw it: a quote in the danger tone, which a reader hears.
        const alert = byTestId(drawn, "pair-failed");
        expect([alert.tag, alert.props.class, alert.props["data-tone"], alert.props.role, textOf(alert)], layout).toEqual(["p", "quote failed", "danger", "alert", FAILED]);
        // Its pane is the list, or the one pane there is; and it is the pane's own child, not a thing that scrolls away.
        // In a detail's one pane it is the one child of the pane's part that is laid over the scroller.
        const pane = layout === "one" ? drawn[0]! : byTestId(drawn, "list");
        const over = all([pane], (el) => el.props.class === "laid-over");
        if (layout === "one" && route.name === "settings") {
          expect(over.map((part) => [pane.children.indexOf(part), part.children.indexOf(alert)]), layout + " " + route.name).toEqual([[2, 0]]);
        } else {
          expect(over, layout + " " + route.name).toEqual([]);
          expect(pane.children.indexOf(alert), layout + " " + route.name).toBe(2);
        }
        expect(all(all(drawn, (el) => String(el.props.class).split(" ").includes("scroll")), (el) => el === alert), layout).toEqual([]);
        expect(all(all(drawn, (el) => el.props.class === "foot-band"), (el) => el === alert), layout).toEqual([]);
      }
    }

    // With no failure the app hands the frame nothing, and no pane gains a part.
    for (const nothing of [false, null, undefined]) {
      const drawn = expand(Frame({ notices, layout: "three", route: { name: "fleet" }, freshness: line, failed: nothing })) as El[];
      expect(drawn.map(parts), String(nothing)).toEqual([WITHOUT, ["bar", "freshness", "scroll scroll--last"], DETAIL]);
    }
  });

  // The foot band (J95, the owner's ruling of 2026-12-01): every line that
  // comes for a moment and goes again stands in one band at the foot of the
  // screen, a part that is always drawn, with a line or without, which the
  // sheet keeps one height, so that nothing above it moves when a line comes
  // or goes. The frame draws it once: under 700 it is the last part of the
  // one pane, the list's, the frame's own detail's, or a whole pane's, an
  // item's screen, a side screen or the review, which is handed it with what
  // is pinned and whose sheet puts it at the screen's foot; from 700 it is
  // the detail's, the frame's own or a whole pane's, and the list has none.
  // It holds the page's one notice and then the undo strip, and nothing else.
  // Until J95 the strip had a room at the top of the frame's own detail pane
  // (W5's fix wave, X13) and lay over the list's foot, and the notice lay
  // over the top of a scroller.
  it("theFootBandIsTheLastPartOfThePaneThatHasItAndHoldsTheNoticeAndTheStrip", () => {
    const strip = h("div", { "class": "strip", "data-testid": "strip" });
    const failed = h(PairFailed, { line: FAILED });
    const drawn = (layout: Layout, route: Route, more: object = {}): El[] => expand(Frame({ notices, layout, route, freshness: line, failed, strip, ...more })) as El[];
    const bands = (nodes: El[]): El[] => all(nodes, (el) => el.props.class === "foot-band");
    const holds = (band: El): unknown[] => (band.children as El[]).map((child) => child.props["data-testid"]);
    for (const route of [{ name: "settings" }, { name: "health" }] as const) {
      // In one column: the bar, the freshness line's room, what is laid over the scroller, the scroller, the band.
      const one = drawn("one", route);
      expect(one.map(parts), route.name).toEqual([["bar", "freshness-room", "laid-over", "scroll", "foot-band"]]);
      // Beside a list: the bar, the scroller, the band; and the list has no band, and its scroller is its last part.
      for (const layout of ["two", "three"] as const) {
        const panes = drawn(layout, route);
        expect(parts(byTestId(panes, "detail")), layout + " " + route.name).toEqual(["bar", "scroll", "foot-band"]);
        expect(parts(byTestId(panes, "list")), layout + " " + route.name).toEqual(["bar", "freshness", "quote failed", "scroll scroll--last"]);
      }
      // The band is a part of its own, with the class and its test id and no more, and holds the notice and the strip the app handed.
      for (const layout of ["one", "two", "three"] as const) {
        const [band, ...others] = bands(drawn(layout, route));
        expect(others, layout).toEqual([]);
        expect([band!.tag, band!.props, holds(band!)], layout + " " + route.name).toEqual(["div", { "class": "foot-band", "data-testid": "foot-band" }, ["stream-line", "strip"]]);
        // With no strip handed the band is drawn all the same, and holds the notice alone, which is in the page while it has nothing to say.
        for (const nothing of [undefined, null, false]) {
          const [bare] = bands(drawn(layout, route, { strip: nothing }));
          expect([bare!.props, (bare!.children as El[]).map((child) => [child.props.class, child.children])], layout + " " + String(nothing))
            .toEqual([{ "class": "foot-band", "data-testid": "foot-band" }, [["notice", []]]]);
        }
      }
    }
    // The list's pane, in one column, ends in the band too, after its scroller.
    for (const route of [{ name: "stream" }, { name: "fleet" }, { name: "history" }] as const) {
      const one = drawn("one", route);
      expect(one.map(parts), route.name).toEqual([["bar", "freshness", "quote failed", "scroll", "foot-band"]]);
      expect(bands(one).map(holds), route.name).toEqual([["stream-line", "strip"]]);
      // Beside it from 700 the frame's own detail pane, which holds nothing there, has the band as it has on Settings.
      for (const layout of ["two", "three"] as const) {
        const panes = drawn(layout, route);
        expect(bands([byTestId(panes, "list")]), layout + " " + route.name).toEqual([]);
        expect(parts(byTestId(panes, "detail")), layout + " " + route.name).toEqual(["bar", "scroll", "foot-band"]);
      }
    }
    // A whole pane is handed the band with what is pinned: an item's screen, a side screen and the review draw it, and their own sheets put it at their foot.
    // In one column an item's screen is handed no room for the freshness line among them (J116; anItemsPageInOneColumnIsHandedTheLinesRoomApart, below).
    const screen = (pinned: unknown): unknown => h("div", { "data-testid": "whole" }, pinned as never);
    for (const [route, more] of [[{ name: "item", tag: "0123456789abcdef" }, { item: screen }], [{ name: "fleet" }, { side: screen }], [{ name: "stream" }, { side: screen }],
      [{ name: "health" }, { review: screen }]] as const) {
      for (const layout of ["one", "two", "three"] as const) {
        const panes = drawn(layout, route, more);
        const detail = byTestId(panes, "detail");
        expect(parts(detail), layout + " " + route.name).toEqual(["whole"]);
        expect(parts(byTestId([detail], "whole")), layout + " " + route.name)
          .toEqual(layout !== "one" ? ["foot-band"] : route.name === "item" ? ["laid-over", "foot-band"] : ["freshness-room", "laid-over", "foot-band"]);
        expect(bands(panes).map(holds), layout + " " + route.name).toEqual([["stream-line", "strip"]]);
        expect([all(panes, (el) => el.props["data-testid"] === "strip").length, all(panes, (el) => el.props["data-testid"] === "stream-line").length], layout + " " + route.name).toEqual([1, 1]);
      }
    }
  });

  // Under 700 the one pane has all that the frame pins, and a detail's pane
  // holds controls that write under it: an item's options, a chat's list, a
  // detail's panels, Health's Acknowledge, Settings' own. So nothing that
  // comes and goes may stand in flow above them (W7's Task 17). The frame
  // hands a detail's one pane, its own or a whole pane's, two parts before
  // the scroller, in this order: the freshness line in a room, which the
  // sheet keeps one height, the line's one line, so that a line whose words
  // wrap lies over what is under it; and one part that the sheet gives no
  // height, which holds a failed pairing's line, laid over the top of the
  // pane's scroller. The notice stood in that part until J95, and is the
  // foot band's. The list's pane has the two lines as its own parts, which
  // the sheet lays out itself, and from 700 a detail is handed neither.
  //
  // An item's screen is handed the room apart, as a second thing (J116,
  // John's ruling of 2026-12-02: "On an item page the tab bar is not drawn
  // ... and the freshness state moves into the top bar as a dot and a
  // word"): its own page and a chat's draw no room, and it puts the room
  // before what is pinned only around a side screen that stands over the
  // item, which is what the screen of this test does with it
  // (anItemsPageInOneColumnIsHandedTheLinesRoomApart, below, holds the page
  // that draws none).
  it("inADetailsOnePaneTheFreshnessLineHasARoomAndAFailedPairingsLineIsLaidOverTheScroller", () => {
    const strip = h("div", { "class": "strip", "data-testid": "strip" });
    const drawn = (layout: Layout, route: Route, more: object = {}): El[] => expand(Frame({ notices, layout, route, freshness: line, strip, ...more })) as El[];
    const named = (nodes: El[], name: string): El[] => all(nodes, (el) => el.props.class === name);
    const screen = (pinned: unknown): unknown => h("div", { "data-testid": "whole" }, pinned as never);
    // The item's screen under a side screen: the room, then what is pinned (ItemScreen.tsx, `covering`).
    const covered = (pinned: unknown, room: unknown): unknown => h("div", { "data-testid": "whole" }, room as never, pinned as never);
    const failed = h(PairFailed, { line: FAILED });
    const details = [[{ name: "settings" }, {}], [{ name: "health" }, {}], [{ name: "item", tag: "0123456789abcdef" }, { item: covered }], [{ name: "fleet" }, { side: screen }],
      [{ name: "stream" }, { side: screen }], [{ name: "health" }, { review: screen }]] as const;
    for (const [route, more] of details) {
      const about = route.name + " " + Object.keys(more).join("");
      const whole = Object.keys(more).length > 0;
      const [pane, ...others] = drawn("one", route, { ...more, failed });
      expect(others, about).toEqual([]);
      // The frame's own pane has them between its bar and its scroller; a whole pane is handed them, for its screen to place under its own bar.
      const holder = whole ? byTestId([pane!], "whole") : pane!;
      expect(parts(holder), about).toEqual(whole ? ["freshness-room", "laid-over", "foot-band"] : ["bar", "freshness-room", "laid-over", "scroll", "foot-band"]);
      // The room is a part of its own, with the class and no more, and holds the line the app handed and nothing else.
      const [room, ...rooms] = named([pane!], "freshness-room");
      expect(rooms, about).toEqual([]);
      expect([room!.tag, room!.props, room!.children], about).toEqual(["div", { class: "freshness-room" }, [byTestId([pane!], "freshness")]]);
      // What is laid over the scroller is one part, with the class and no more: a failed pairing's line.
      const [over, ...overs] = named([pane!], "laid-over");
      expect(overs, about).toEqual([]);
      expect([over!.tag, over!.props, (over!.children as El[]).map((child) => child.props["data-testid"])], about).toEqual(["div", { class: "laid-over" }, ["pair-failed"]]);
      // With no failure the part is there, and holds nothing.
      for (const nothing of [false, null, undefined]) {
        const [bare] = named(drawn("one", route, { ...more, failed: nothing }), "laid-over");
        expect(bare!.children, about + " " + String(nothing)).toEqual([]);
      }
      // From 700 the two lines are the list's, and a detail has neither part.
      for (const layout of ["two", "three"] as const) {
        const panes = drawn(layout, route, { ...more, failed });
        expect([named(panes, "freshness-room"), named(panes, "laid-over")], layout + " " + about).toEqual([[], []]);
        expect(parts(byTestId(panes, "list")), layout + " " + about).toEqual(["bar", "freshness", "quote failed", "scroll scroll--last"]);
      }
    }
    // The list's one pane has neither part: the sheet lays a failed pairing's line over its scroller (base.css, `.col--list`).
    for (const route of [{ name: "stream" }, { name: "fleet" }, { name: "history" }] as const) {
      const one = drawn("one", route, { failed });
      expect([named(one, "freshness-room"), named(one, "laid-over")], route.name).toEqual([[], []]);
      expect(one.map(parts), route.name).toEqual([["bar", "freshness", "quote failed", "scroll", "foot-band"]]);
    }
  });

  // J116: in one column an item's screen is handed, as what it pins under
  // its bar, the part laid over the scroller and the foot band, and no room
  // for the freshness line; and the room apart, the one part with the class
  // and the line the app handed, which a screen that draws its own page
  // leaves undrawn. Beside a list it is handed the band alone and no room:
  // the list has the line.
  it("anItemsPageInOneColumnIsHandedTheLinesRoomApart", () => {
    const strip = h("div", { "class": "strip", "data-testid": "strip" });
    const route: Route = { name: "item", tag: "0123456789abcdef" };
    const handed: ComponentChildren[][] = [];
    const screen = (...given: ComponentChildren[]): ComponentChildren => {
      handed.push(given);
      return h("div", { "data-testid": "whole" }, given[0]);
    };
    const one = expand(Frame({ notices, layout: "one", route, freshness: line, strip, item: screen })) as El[];
    expect(one.map(parts)).toEqual([["whole"]]);
    expect(parts(byTestId(one, "whole"))).toEqual(["laid-over", "foot-band"]);
    expect([all(one, (el) => el.props.class === "freshness-room"), all(one, (el) => el.props["data-testid"] === "freshness")]).toEqual([[], []]);
    expect(handed).toHaveLength(1);
    const [room] = expand(handed[0]![1] as never) as [El];
    expect([room.tag, room.props, (room.children as El[]).map((child) => child.props["data-testid"])]).toEqual(["div", { class: "freshness-room" }, ["freshness"]]);
    for (const layout of ["two", "three"] as const) {
      handed.length = 0;
      const wide = expand(Frame({ notices, layout, route, freshness: line, strip, item: screen })) as El[];
      expect(parts(byTestId(wide, "whole")), layout).toEqual(["foot-band"]);
      expect(handed.map((given) => given.length), layout).toEqual([1]);
    }
    // The frame's own source: the item's page alone is handed so, in one column, and every other whole pane the room with what is pinned.
    const frame = readText("src/ui/Frame.tsx");
    expect(frame).toContain('if (route.name === "item" && typeof item === "function") return wholePane((under) => item(under, room), <>{laidOver}{band}</>);');
    expect(frame).toContain("if (whole !== null) return wholePane(whole, <>{overADetail}{band}</>);");
    expect(frame.match(/item\(under, room\)/g)).toHaveLength(1);
  });

  it("theListsBarHoldsTheRootsHeadingAndTheOthersAreEmpty", () => {
    for (const [route, label] of [[{ name: "stream" }, "Inbox"], [{ name: "history" }, "Read"], [{ name: "fleet" }, "Fleet"], [{ name: "health" }, "Health"],
      [{ name: "settings" }, "Settings"], [{ name: "item", tag: "t-1" }, "Inbox"]] as const) {
      for (const layout of ["one", "two", "three"] as const) {
        const drawn = frame(layout, route);
        // The stream's root has its heading under a test id of its own, an item's route with it; it is the same element.
        const heading = byTestId(drawn, label === "Inbox" ? "stream-title" : "root-title");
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

  // The stream's heading carries the stream's counts after its name (S5.3):
  // what follows the name in the title the app hands over, and nothing
  // before a session stands. No other root's heading takes them.
  it("theStreamsHeadingCarriesItsCountsAfterItsName", () => {
    const titled = (layout: Layout, route: Route, streamTitle: string | null): El[] =>
      expand(Frame({ notices, layout, route, freshness: line, streamTitle })) as El[];
    for (const layout of ["one", "two", "three"] as const) {
      for (const route of [{ name: "stream" }, { name: "item", tag: "t-1" }] as const) {
        const heading = byTestId(titled(layout, route, "Inbox 44 \u00B7 11 on clio"), "stream-title");
        expect([heading.props.id, textOf(heading)], layout + " " + route.name).toEqual(["root-title", "Inbox 44 \u00B7 11 on clio"]);
        expect((heading.children as El[]).map((part) => [part.props.class, textOf(part)]), layout).toEqual([["display", "Inbox"], ["root-title-rest", " 44 \u00B7 11 on clio"]]);
        expect(textOf(byTestId(titled(layout, route, "Inbox"), "stream-title")), layout).toBe("Inbox");
        expect(textOf(byTestId(titled(layout, route, null), "stream-title")), layout).toBe("Inbox");
      }
      expect(textOf(byTestId(titled(layout, { name: "fleet" }, "Inbox 44"), "root-title")), layout).toBe("Fleet");
    }
  });

  // The stream is the app's to draw and the frame's to place (section 8): in
  // the list's scroller on the routes `stream` and `item`, beside the detail;
  // in one column on the route `stream` alone, an item's screen being the
  // detail's there; and on no other route.
  it("theStreamStandsInTheListsScrollerOnItsRoutes", () => {
    const stream = h("div", { "data-testid": "stream" });
    const placed = (layout: Layout, route: Route): El[] => expand(Frame({ notices, layout, route, freshness: line, stream })) as El[];
    const streams = (drawn: El[]): El[] => all(drawn, (el) => el.props["data-testid"] === "stream");
    for (const layout of ["two", "three"] as const) {
      for (const route of [{ name: "stream" }, { name: "item", tag: "t-1" }] as const) {
        const drawn = placed(layout, route);
        const [scroller] = all([byTestId(drawn, "list")], (el) => el.props.class === "scroll scroll--last");
        expect(scroller!.children, layout + " " + route.name).toEqual(streams(drawn));
        expect(streams(drawn), layout + " " + route.name).toHaveLength(1);
      }
      for (const route of [{ name: "history" }, { name: "fleet" }, { name: "health" }, { name: "settings" }, { name: "pair" }] as const)
        expect(streams(placed(layout, route)), layout + " " + route.name).toEqual([]);
    }
    // In one column the list's scroller is its pane's last part no more: the foot band stands under it (J95).
    const one = placed("one", { name: "stream" });
    const [scroller] = all([byTestId(one, "list")], (el) => el.props.class === "scroll");
    expect(scroller!.children).toEqual(streams(one));
    expect(streams(one)).toHaveLength(1);
    for (const route of [{ name: "item", tag: "t-1" }, { name: "fleet" }, { name: "settings" }] as const) expect(streams(placed("one", route)), route.name).toEqual([]);
    // With no session the app hands nothing over, and the scroller is empty.
    for (const nothing of [false, null, undefined])
      expect(all(expand(Frame({ notices, layout: "two", route: { name: "stream" }, freshness: line, stream: nothing })) as El[], (el) => String(el.props.class).split(" ").includes("scroll"))
        .map((el) => el.children), String(nothing)).toEqual([[], []]);
  });

  // What a pane holds is the app's to draw and the frame's to place, inside
  // the pane's one scroller: Settings' screen in the detail's on Settings'
  // route (test/ui/settings.test.ts holds where else it is not), and with
  // nothing handed every scroller is empty.
  it("whatAPaneHoldsIsInsideItsScroller", () => {
    const settings = h("div", { "data-testid": "settings" });
    for (const layout of ["one", "two", "three"] as const) {
      const detail = byTestId(expand(Frame({ notices, layout, route: { name: "settings" }, freshness: line, settings })) as El[], "detail");
      const [scroller] = all([detail], (el) => String(el.props.class).split(" ").includes("scroll"));
      expect(all([scroller!], (el) => el.props["data-testid"] === "settings"), layout).toHaveLength(1);
      expect(all([detail], (el) => el.props["data-testid"] === "settings"), layout).toHaveLength(1);
      for (const route of [{ name: "fleet" }, { name: "settings" }] as const)
        for (const empty of all(frame(layout, route), (el) => String(el.props.class).split(" ").includes("scroll"))) expect(empty.children, layout + " " + route.name).toEqual([]);
    }
  });
});

describe("the theme's setting (2.2, 4.7)", () => {
  it("theThemeIsAGroupOfThreePressedButtons", () => {
    const picked: string[] = [];
    const tree = expand(ThemeSetting({ theme: "dark", onChoose: (t) => picked.push(t) }));
    const group = all(tree, (e) => e.props.role === "group")[0]!;
    expect([group.props.class, group.props["aria-labelledby"], textOf(all(tree, (e) => e.props.id === "theme-label"))]).toEqual(["seg", "theme-label", "Theme"]);
    const buttons = all([group], (e) => e.tag === "button");
    expect(buttons.map((b) => [b.props["data-testid"], textOf(b), b.props["aria-pressed"]])).toEqual([["theme-system", "System", "false"], ["theme-light", "Light", "false"], ["theme-dark", "Dark", "true"]]);
    (buttons[1]!.props.onClick as (e: unknown) => void)({});
    expect(picked).toEqual(["light"]);
  });

  // The setting is a section of its name, in the label style, over the group;
  // each choice is a button of the look and nothing else; and it calls no hook.
  it("theSettingIsItsNameOverTheGroupAndKeepsNothing", () => {
    const [section] = expand(ThemeSetting({ theme: "system", onChoose: () => undefined })) as [El];
    expect([section.tag, section.props.class, section.props["data-testid"]]).toEqual(["section", "setting", "theme-setting"]);
    expect((section.children as El[]).map((child) => [child.tag, child.props.class, child.props.id])).toEqual([["h2", "label", "theme-label"], ["div", "seg", undefined]]);
    const buttons = all([section], (el) => el.tag === "button");
    expect(buttons.map((button) => [button.props.class, button.props.type, button.props["aria-pressed"]])).toEqual([
      ["btn", "button", "true"], ["btn", "button", "false"], ["btn", "button", "false"]]);
    // The group holds the three buttons and nothing between them, so that the sheet joins them.
    expect((section.children[1] as El).children).toEqual(buttons);
    // Each choice gives its own word to the caller.
    const picked: string[] = [];
    for (const button of all(expand(ThemeSetting({ theme: "light", onChoose: (choice) => picked.push(choice) })), (el) => el.tag === "button"))
      (button.props.onClick as (event: unknown) => void)({});
    expect(picked).toEqual(["system", "light", "dark"]);
    expect(readText("src/ui/settings/ThemeSetting.tsx")).not.toMatch(/useState|useEffect|useRef|useSignal|style=/);
  });
});

describe("this device (4.3, 4.5)", () => {
  // A card that stands alone: its heading in the label style, and each row a
  // label over its value in the mono face. The storage's line is whole in
  // itself, and is there once the browser has said which holds.
  it("thisDeviceIsACardOfLabelsOverValues", () => {
    const of = (persistent: boolean | null): El[] => expand(ThisDevice({
      app: { device: new Cell({ deviceId: "d-1", fingerprint: "ab".repeat(32), bundle: "b-1" }), persistent: new Cell<boolean | null>(persistent) } as unknown as InboxApp,
    })) as El[];
    const [card] = of(null) as [El];
    expect([card.tag, card.props.class, card.props["data-testid"]]).toEqual(["section", "card", "this-device"]);
    const [heading, ...rows] = card.children as El[];
    expect([heading!.tag, heading!.props.class, textOf(heading!)]).toEqual(["h2", "label", "This device"]);
    expect(rows.map((row) => (row.children as El[]).map((part) => [part.props.class, part.props["data-testid"], textOf(part)]))).toEqual([
      [["field-label", undefined, "Id"], ["mono", "device-id", "d-1"]],
      [["field-label", undefined, "sig"], ["mono", "device-fingerprint", "ab".repeat(32)]],
      [["field-label", undefined, "Build"], ["mono", "device-bundle", "b-1"]],
    ]);
    // The text is what it was before the card: the heading, then each label and its value.
    expect(textOf(card)).toBe("This deviceIdd-1sig" + "ab".repeat(32) + "Buildb-1");
    for (const [persistent, words] of [[true, "Storage: persistent"], [false, "Storage: the browser may clear it, and this browser would then be paired again"]] as const) {
      const storage = byTestId(of(persistent), "device-storage");
      expect([textOf(storage), storage.children.length], words).toEqual([words, 1]);
      // Between the key's fingerprint and the build, as before.
      expect((of(persistent)[0]!.children as El[]).map((part) => part.props["data-testid"] ?? (part.children[1] as El | undefined)?.props["data-testid"] ?? part.tag))
        .toEqual(["h2", "device-id", "device-fingerprint", "device-storage", "device-bundle"]);
    }
    // No card in a card, and none of the foundation's classes.
    expect(all(of(true), (el) => /(?:^| )(?:card|rows?|value|this-device)(?: |$)/.test(String(el.props.class))).map((el) => el.props.class)).toEqual(["card"]);
    // Without a pairing there is no device to show.
    expect(expand(ThisDevice({ app: { device: new Cell(null), persistent: new Cell<boolean | null>(null) } as unknown as InboxApp }))).toEqual([]);
  });
});

describe("the pairing screens (4.3 to 4.5)", () => {
  const screen = readText("src/ui/pair/PairScreen.tsx");
  const unpaired = readText("src/ui/pair/Unpaired.tsx");

  // A failure's line is a quote in the danger tone, which a reader hears at once.
  it("aFailedPairingsLineIsAQuoteInTheDangerTone", () => {
    const [failed] = expand(PairFailed({ line: FAILED })) as [El];
    expect([failed.tag, failed.props, textOf(failed)]).toEqual(["p", { "class": "quote failed", "data-tone": "danger", "role": "alert", "data-testid": "pair-failed" }, FAILED]);
  });

  // The screen is the root's own scroller: the freshness line at its top, and
  // under it the one card, which is the page's main part.
  it("theScreenIsThePairWithTheFreshnessLineOverItsCard", () => {
    expect(screen).toMatch(/\n    <div class="pair">\n      \{freshness\}\n      <main class="card">\n        <StepView [^\n]*\/>\n      <\/main>\n    <\/div>\n/);
    expect(screen.match(/class="(?:pair|card)"/g)).toEqual(['class="pair"', 'class="card"']);
  });

  // The acts are buttons of the look: the recommended one, the one that wipes
  // the stores (E4), and a plain one that cancels. The one that posts is busy
  // while the pairing is posted (12.2, rule 7), and takes the focus when it shows.
  it("theActsAreButtonsOfTheLook", () => {
    expect(screen).toContain('<PairButton testId="pair-button" variant="primary" line={L.pairThisBrowser} posting={posting} onPress={pair} />');
    expect(screen).toContain('<PairButton testId="pair-replace" variant="danger" line={L.replace} posting={posting} onPress={pair} />');
    expect(screen).toMatch(/<Button testid="pair-cancel" onClick=\{\(\) => void app\.pairing\.cancel\(\)\}>\s*\{L\.cancel\}\s*<\/Button>/);
    expect(screen).toContain("Button({ variants: [variant], testid: testId, busy: posting, onClick: onPress, children: line })");
    expect(screen).toContain("button.current?.focus();");
    // No button but the look's, and no class of the foundation's.
    expect(screen + unpaired).not.toMatch(/<button\b|class="(?:primary|code|choices|failed|pair-form)"/);
  });

  // The wait: the comparison code in its own class, and hera's line as a quote in the attention tone.
  it("theCodeAndHerasLineAreDrawnAsTheirClasses", () => {
    expect(screen).toContain('<p class="pair-code" data-testid="pair-code">{L.confirmOnHera(step.code)}</p>');
    expect(screen).toContain('{step.line !== null && <p class="quote" data-tone="attention" data-testid="pair-line">{step.line}</p>}');
    expect(screen).toContain('<p data-testid="pair-question">{L.replacePairing}</p>');
  });

  // The unpaired line is a paragraph; the paste field is a field of the look,
  // under its hint, which is its label and is tied to it by `for`.
  it("thePasteFieldIsAFieldUnderItsHint", () => {
    expect(unpaired).toContain('<p data-testid="unpaired">{L.notPaired}</p>');
    expect(unpaired).toMatch(/<label class="field-label" for=\{FIELD_ID\}>\s*\{L\.pasteHint\}\s*<\/label>\s*<input\s+ref=\{field\}\s+class="field"\s+id=\{FIELD_ID\}\s+data-testid="pair-paste"\s+type="text"/);
    expect(unpaired.match(/<input\b/g)).toHaveLength(1);
    // A one-time code is nothing for the browser to remember, to capitalise, to check or, on a phone, to correct; and Return in the field, which
    // reads the code, says on a phone's keyboard that it goes on (audit 2, row 14).
    expect(unpaired).toMatch(/autocomplete="off"\s+autocorrect="off"\s+autocapitalize="none"\s+spellcheck=\{false\}\s+enterkeyhint="go"/);
  });

  // Over a paired page that asked to be paired again (J51; the plan's
  // decision 20) the same field stands under the same hint, without the line
  // that says the browser is not paired, which would be false there, and
  // with a plain Cancel under the form that lets the screen go. The screen
  // says which form by the app's phase.
  it("onAPairedPageThePasteFieldStandsWithoutTheUnpairedLineAndWithItsCancel", () => {
    expect(unpaired).toContain("export function Unpaired({ app, paired = false }: UnpairedProps) {");
    expect(unpaired).toContain('{!paired && <p data-testid="unpaired">{L.notPaired}</p>}');
    expect(unpaired).toMatch(/<\/form>\s*\{paired && \(\s*<Button testid="pair-again-cancel" onClick=\{\(\) => app\.leavePairAgain\(\)\}>\s*\{L\.cancel\}\s*<\/Button>\s*\)\}/);
    expect(unpaired.match(/L\.notPaired|pair-again-cancel/g)).toEqual(["L.notPaired", "pair-again-cancel"]);
    expect(screen).toContain('<StepView app={app} step={step} last={before.current} paired={signalOf(app.phase).value === "paired"} />');
    expect(screen).toContain("<Unpaired app={app} paired={paired} />");
    expect(screen.match(/<Unpaired /g)).toHaveLength(1);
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

  // The line whole (C10.2): each segment after the first in an element of its
  // own, after the first's, with the joint core/ put before its words, so that
  // the line reads as core/ joins it; and the alarms' segment says what it is.
  it("eachLaterSegmentIsAnElementOfItsOwnAndTheLineReadsJoined", () => {
    const segments: Segment[] = [{ kind: "connection", text: "Live \u00B7 synced 4 s ago" }, { kind: "alarms", text: "1 alarm" },
      { kind: "hostUnreachable", text: "clio unreachable 2h" }, { kind: "toCheck", text: "1 to check" }];
    const [first, ...rest] = freshnessParts(segments);
    const [whole] = expand(Freshness({ state: "live", line: first!.text, rest })) as [El];
    expect(textOf(whole)).toBe("Live \u00B7 synced 4 s ago \u00B7 1 alarm \u00B7 clio unreachable 2h \u00B7 1 to check");
    expect(textOf(whole)).toBe(freshnessText(segments));
    expect((whole.children as El[]).map((child) => [child.props.class, child.props["data-kind"], textOf(child)])).toEqual([
      ["freshness-dot", undefined, ""], ["freshness-seg", undefined, "Live \u00B7 synced 4 s ago"], ["freshness-seg", "alarm", " \u00B7 1 alarm"],
      ["freshness-seg", undefined, " \u00B7 clio unreachable 2h"], ["freshness-seg", undefined, " \u00B7 1 to check"]]);
    // No later segment, given as none or as an empty list, is no further element.
    expect((expand(Freshness({ state: "live", line: "Live", rest: [] }))[0] as El).children).toHaveLength(2);
  });

  // The coordinator's ruling A1: with no pairing in force the line says that
  // the browser is not paired and has no dot, which is a fault's sign or a
  // live line's; its state is the sheet's to mute it by.
  it("anUnpairedLineHasItsWordsAndNoDot", () => {
    const [unpaired] = expand(Freshness({ state: "unpaired", line: "This browser is not paired." })) as [El];
    expect([unpaired.props["data-state"], textOf(unpaired)]).toEqual(["unpaired", "This browser is not paired."]);
    expect((unpaired.children as El[]).map((child) => child.props.class)).toEqual(["freshness-seg"]);
    expect(all([unpaired], (el) => el.props.class === "freshness-dot")).toEqual([]);
  });

  // J116 (John's ruling of 2026-12-02: on a phone's item page "the freshness
  // state moves into the top bar as a dot and a word"). In a bar the line is
  // the control it was, the anchor to Health with the line's test id and
  // what it says of its state, and of the line it draws the dot and the
  // first segment's word; its name is the whole line, as its segments read
  // one after another on the list's page. A line that begins with no one
  // word, a fault's, has the dot alone, and a dot in every state, so that
  // the control is never empty. A line that opens nothing is no control,
  // and is drawn whole whatever is asked.
  it("inABarTheLineIsItsDotAndOneWordUnderTheWholeLineAsItsName", () => {
    const segments: Segment[] = [{ kind: "connection", text: "Live \u00B7 synced 4 s ago" }, { kind: "alarms", text: "1 alarm" }, { kind: "toCheck", text: "1 to check" }];
    const [first, ...rest] = freshnessParts(segments);
    const clicks: unknown[] = [];
    const onOpen = (event: unknown): void => void clicks.push(event);
    const [live] = expand(Freshness({ state: "live", line: first!.text, rest, alarms: 1, update: "current", onOpen, bar: true })) as [El];
    expect([live.tag, live.props.class, live.props["data-testid"], live.props["data-state"], live.props.href, live.props["data-alarms"], live.props["data-update"]])
      .toEqual(["a", "freshness freshness--bar", "freshness", "live", "/health", 1, "current"]);
    expect((live.children as El[]).map((child) => [child.tag, child.props.class, child.props["aria-hidden"], textOf(child)])).toEqual([
      ["span", "freshness-dot", "true", ""], ["span", "freshness-seg", undefined, "Live"]]);
    expect(live.props["aria-label"]).toBe("Live \u00B7 synced 4 s ago \u00B7 1 alarm \u00B7 1 to check");
    expect(live.props["aria-label"]).toBe(freshnessText(segments));
    const event = { button: 0 };
    (live.props.onClick as (event: unknown) => void)(event);
    expect(clicks).toEqual([event]);
    // The same line on the list's page is named by its own words, the same ones, and has no name beside them.
    const [whole] = expand(Freshness({ state: "live", line: first!.text, rest, onOpen })) as [El];
    expect([whole.props.class, textOf(whole), whole.props["aria-label"]]).toEqual(["freshness", freshnessText(segments), undefined]);
    // Offline, with the time of the last sync or alone: the word.
    for (const line of ["Offline \u00B7 last synced 14:02", "Offline"]) {
      const [off] = expand(Freshness({ state: "offline", line, onOpen, bar: true })) as [El];
      expect([off.props["data-state"], (off.children as El[]).map((child) => [child.props.class, textOf(child)]), off.props["aria-label"]], line)
        .toEqual(["offline", [["freshness-dot", ""], ["freshness-seg", "Offline"]], line]);
    }
    // A line that is a sentence, the clock's, a fault's and hera's refusal, and an unpaired browser's: the dot alone, and the sentence as the name.
    for (const [state, line] of [["backoff", "This device's clock differs from hera's by more than a minute."], ["unpaired", "This browser is not paired."]] as const) {
      const [fault] = expand(Freshness({ state, line, onOpen, bar: true })) as [El];
      expect([fault.tag, fault.props.class, (fault.children as El[]).map((child) => child.props.class), fault.props["aria-label"]], state)
        .toEqual(["a", "freshness freshness--bar", ["freshness-dot"], line]);
    }
    // With no hand to open Health it is the line it was, whole.
    const [plain] = expand(Freshness({ state: "live", line: first!.text, rest, bar: true })) as [El];
    expect([plain.tag, plain.props.class, textOf(plain), "aria-label" in plain.props]).toEqual(["div", "freshness", freshnessText(segments), false]);
  });

  // The line that ticks draws through the one above, with the words core/
  // gives it: the first segment's, and after it every other segment: the
  // device's alarms that stand, what the gateway's health and counts give,
  // and that an update is ready (test/ui/health.test.ts holds what it hands
  // of the alarms, the update and the way to Health).
  it("theTickingLineDrawsTheSameParts", () => {
    const text = readText("src/ui/FreshnessLine.tsx");
    expect(text).toContain("<Freshness state={state} line={connectionSegment(state, connection, at.value, timeZone)} rest={freshnessParts(said).slice(1)}\n");
    // Beside the whole line that opens Health the update is a control of its own, and the line leaves that segment
    // out (John's ruling of 2026-12-03); a bar's line and a pairing screen's say it in their words as before.
    expect(text).toContain("const beside = onOpen !== undefined && bar !== true;");
    expect(text).toContain('const said = beside ? segments.filter((segment) => segment.kind !== "updateReady") : segments;');
    expect(text).toContain("{beside && <UpdateControl app={app} hidden={hidden === true} now={now} />}");
    expect(text).toMatch(/const segments = freshnessSegments\(\{\n\s+state, connection, alarms, health: signalOf\(app\.health\)\.value, counts: signalOf\(app\.counts\)\.value, updateReady: updateIsReady\(update\), nowMs: at\.value, timeZone,\n\s+\}\);/);
  });
});

describe("the notice line (4.9)", () => {
  it("aNoticeIsAStatusLineThatIsAlwaysThere", () => {
    // With no text: the one element, which a reader's software watches, and nothing in it. The sheet hides it while it is empty.
    // It listens for a finger's lifting, with a text and without (below).
    expect(expand(Notice({ view: { text: null, tone: "neutral" } }))).toEqual([
      { tag: "div", props: { "class": "notice", "role": "status", "data-tone": "neutral", "data-testid": "stream-line", "onTouchEnd": tapTaken }, children: [] }]);
    // With a text: that text alone as its child, and the tone as its attribute.
    expect(expand(Notice({ view: { text: "No item for that link.", tone: "neutral" } }))).toEqual([
      { tag: "div", props: { "class": "notice", "role": "status", "data-tone": "neutral", "data-testid": "stream-line", "onTouchEnd": tapTaken }, children: ["No item for that link."] }]);
    for (const tone of ["success", "warning"] as const) {
      const [toned] = expand(Notice({ view: { text: "Id copied", tone } })) as [El];
      expect([toned.props["data-tone"], toned.children], tone).toEqual([tone, ["Id copied"]]);
    }
    // Another place's line has its own test id, and is the same element.
    const [elsewhere] = expand(Notice({ view: { text: null, tone: "neutral" }, testid: "chat-line" })) as [El];
    expect(elsewhere.props).toEqual({ "class": "notice", "role": "status", "data-tone": "neutral", "data-testid": "chat-line", "onTouchEnd": tapTaken });
    expect(readText("src/ui/look/Notice.tsx")).not.toMatch(/useState|useEffect|useRef|useSignal|style=/);
  });

  // A finger lifted from the notice, which came down on it: the touch is ended there, and no click comes of it for a row the notice is
  // laid over (look/tapEnds.ts; a browser's own engine proves it, e2e/stream.spec.ts, aPressOnTheNoticeReachesNoRow). The notice holds
  // no button, so every tap on it is one on its own ground; a touch that can no longer be ended, a scroll's of a notice of many lines,
  // is left alone. It is the one rule the strip's region has, by the one listener.
  it("aFingersTapOnTheNoticeEndsAtTheNotice", () => {
    const [shown] = expand(Notice({ view: { text: "No item for that link.", tone: "neutral" } })) as [El];
    expect(shown.props.onTouchEnd).toBe(tapTaken);
    expect([tapEnds(true, false), tapEnds(false, false)]).toEqual([true, false]);
  });

  // The frame draws the board's notice in the foot band (J95), its first
  // part, in the pane that has the band: the one pane under 700, and the
  // detail from there. It is there with nothing to say, and says what the
  // board shows.
  it("theFrameDrawsTheBoardsNoticeInTheFootBand", async () => {
    const clock = new TestClock();
    const board = boardOf(clock);
    const drawn = (layout: Layout, route: Route): El[] => expand(Frame({ notices: board, layout, route, freshness: line })) as El[];
    const cases = [["three", { name: "fleet" }, "detail"], ["two", { name: "stream" }, "detail"], ["one", { name: "stream" }, "list"], ["one", { name: "settings" }, "detail"],
      ["one", { name: "item", tag: "t-1" }, "detail"]] as const;
    for (const [layout, route, which] of cases) {
      const panes = drawn(layout, route);
      const notice = byTestId(panes, "stream-line");
      expect([notice.tag, notice.props, notice.children], layout + " " + route.name).toEqual([
        "div", { "class": "notice", "role": "status", "data-tone": "neutral", "data-testid": "stream-line", "onTouchEnd": tapTaken }, []]);
      // It is the first child of the band, which is the last part of its pane, after the scroller; and no pane scrolls it away.
      const pane = byTestId(panes, which), band = pane.children.at(-1) as El;
      expect([band.props.class, band.children.indexOf(notice), String((pane.children.at(-2) as El).props.class).split(" ")[0]], layout + " " + route.name).toEqual(["foot-band", 0, "scroll"]);
      expect(all(panes, (el) => el.props["data-testid"] === "stream-line"), layout + " " + route.name).toHaveLength(1);
      expect(all(all(panes, (el) => String(el.props.class).split(" ").includes("scroll")), (el) => el === notice), layout + " " + route.name).toEqual([]);
    }
    board.show("No item for that link.", "neutral");
    for (const [layout, route] of cases) expect(textOf(byTestId(drawn(layout, route), "stream-line")), layout + " " + route.name).toBe("No item for that link.");
    board.show("Id copied", "success");
    expect(byTestId(drawn("two", { name: "fleet" }), "stream-line").props["data-tone"]).toBe("success");
    // A success lapses, and the line is there still, with nothing in it.
    await clock.advance(4_000);
    const lapsed = byTestId(drawn("two", { name: "fleet" }), "stream-line");
    expect([lapsed.props["data-tone"], lapsed.children]).toEqual(["neutral", []]);
    // The frame draws the look's own line from the board's cell, and no line of its own.
    const text = readText("src/ui/Frame.tsx");
    expect(text).toContain("<Notice view={signalOf(notices.view).value} />");
    expect(text.match(/<Notice\b/g)).toHaveLength(1);
  });
});

describe("a sheet (4.6)", () => {
  const close = (): void => undefined;

  it("aSheetIsANativeDialogNamedByItsTitle", () => {
    const tree = expand(SheetShell({ kind: "reply", title: "Reply", onClose: close }));
    const [dialog] = tree as [El];
    expect(tree).toHaveLength(1);
    expect([dialog.tag, dialog.props]).toEqual(["dialog", { "class": "sheet", "data-testid": "sheet", "data-sheet": "reply", "aria-labelledby": "sheet-title-reply" }]);
    // Its head is the title, an h2 with the id the dialog names, and the one button that closes it; then its body. With no actions it has no foot.
    expect((dialog.children as El[]).map((child) => [child.tag, child.props.class])).toEqual([["header", "sheet-head"], ["div", "sheet-body"]]);
    const [head, body] = dialog.children as [El, El];
    expect((head.children as El[]).map((child) => child.tag)).toEqual(["h2", "button"]);
    const headings = all(tree, (el) => el.tag === "h2");
    expect(headings.map((heading) => [heading.props, textOf(heading)])).toEqual([[{ "class": "sheet-title", "id": "sheet-title-reply" }, "Reply"]]);
    const buttons = all(tree, (el) => el.tag === "button");
    expect(buttons.map((button) => button.props)).toEqual([
      { "type": "button", "class": "btn btn--icon btn--quiet", "aria-label": "Close", "title": "Close", "data-testid": "sheet-close", "onClick": close }]);
    expect((buttons[0]!.children as El[]).map((child) => [child.tag, child.props["data-icon"]])).toEqual([["svg", "close"]]);
    expect(body.children).toEqual([]);
    expect(all(tree, (el) => el.tag === "footer")).toEqual([]);
    // The dialog's role, that it is modal and its backdrop are the browser's own: none is written by hand.
    expect(all(tree, (el) => "role" in el.props || "aria-modal" in el.props || String(el.props.class).split(" ").includes("scrim"))).toEqual([]);
    // Nor does the shell open the dialog, or keep anything: its code, without its comments, names none of these.
    const code = readText("src/ui/look/SheetShell.tsx").split("\n").filter((written) => !written.trimStart().startsWith("//")).join("\n");
    expect(code).toContain("<dialog ");
    expect(code).not.toMatch(/role=|aria-modal|scrim|showModal|useState|useEffect|useRef|useSignal|style=/);
  });

  // The body holds what the caller gives it, and the foot is there only when actions are given.
  it("aSheetsBodyIsItsChildrenAndItsFootItsActions", () => {
    const tree = expand(SheetShell({ kind: "more", title: "More options", onClose: close, children: h("p", { id: "inside" }, "One"), actions: [h(Button, { children: "Cancel" }), h(Button, { variants: ["primary"], children: "Send" })] }));
    const [dialog] = tree as [El];
    expect([dialog.props["data-sheet"], dialog.props["aria-labelledby"], all(tree, (el) => el.tag === "h2").map((heading) => heading.props.id)]).toEqual(["more", "sheet-title-more", ["sheet-title-more"]]);
    expect((dialog.children as El[]).map((child) => [child.tag, child.props.class])).toEqual([["header", "sheet-head"], ["div", "sheet-body"], ["footer", "sheet-actions"]]);
    const [, body, foot] = dialog.children as [El, El, El];
    expect((body.children as El[]).map((child) => [child.tag, child.props.id, textOf(child)])).toEqual([["p", "inside", "One"]]);
    expect((foot.children as El[]).map((child) => [child.tag, child.props.class, textOf(child)])).toEqual([["button", "btn", "Cancel"], ["button", "btn btn--primary", "Send"]]);
    // Actions that draw nothing are no actions.
    for (const none of [null, undefined, false, []]) expect(all(expand(SheetShell({ kind: "reply", title: "Reply", onClose: close, actions: none })), (el) => el.tag === "footer"), String(none)).toEqual([]);
  });

  // The caller opens the dialog, by the element its ref is given; `open`, when it is given, is the dialog's own attribute.
  it("aSheetHandsItsDialogToTheCallersRef", () => {
    expect((expand(SheetShell({ kind: "reply", title: "Reply", onClose: close, open: true }))[0] as El).props.open).toBe(true);
    expect("open" in (expand(SheetShell({ kind: "reply", title: "Reply", onClose: close }))[0] as El).props).toBe(false);
    expect(readText("src/ui/look/SheetShell.tsx")).toMatch(/<dialog class="sheet" data-testid="sheet" data-sheet=\{props\.kind\} aria-labelledby=\{titleId\} ref=\{props\.dialogRef\} open=\{props\.open\}>/);
  });
});

describe("a time (5)", () => {
  const AT = "2026-11-07T22:20:05.123Z";

  it("aTimeIsATimeElementWithTheWireTimeAndItsExactTitle", () => {
    const drawn = expand(Time({ at: AT, text: "14:20", timeZone: "America/Los_Angeles", testid: "row-age" }));
    const [time] = drawn as [El];
    expect(drawn).toHaveLength(1);
    expect([time.tag, time.props, time.children]).toEqual([
      "time", { "datetime": AT, "title": "Saturday 7 November 2026, 14:20:05", "data-testid": "row-age" }, ["14:20"]]);
    // What is no wire time has no exact form: the element is there, with its text and with no title.
    const [loose] = expand(Time({ at: "yesterday", text: "14:20", timeZone: "America/Los_Angeles", testid: "row-age" })) as [El];
    expect([loose.tag, loose.props, textOf(loose)]).toEqual(["time", { "datetime": "yesterday", "data-testid": "row-age" }, "14:20"]);
  });

  // The title is the reader's zone's, the text is the caller's own words, and
  // a time with no test id has none. A moment that has the wire's form and
  // does not exist is no wire time either.
  it("aTimesTitleIsItsZonesAndItsTextIsTheCallers", () => {
    const [age] = expand(Time({ at: AT, text: "4 min", timeZone: "Asia/Kolkata" })) as [El];
    expect([age.props, age.children]).toEqual([{ "datetime": AT, "title": "Sunday 8 November 2026, 03:50:05" }, ["4 min"]]);
    for (const at of ["2026-02-30T00:00:00.000Z", "2026-11-07T22:20:05Z", "2026-11-07 22:20:05.123Z", ""])
      expect("title" in (expand(Time({ at, text: "4 min", timeZone: "UTC" }))[0] as El).props, at).toBe(false);
    // It is a function of its props: it keeps nothing, writes no style and holds no word of its own.
    expect(readText("src/ui/look/Time.tsx")).not.toMatch(/useState|useEffect|useRef|useSignal|style=|new Date|Date\.now/);
  });
});

// W7's Task 27 (parked by W5's fix wave as `one hook for the redraw after a
// wait and one exported flag`): two pieces that the screens each wrote out.
// A hook cannot be run here, where there is no DOM: it is held by its text,
// and a browser's own engine proves the waits it ends (the end-to-end cases
// of the screens that call it).
describe("what the screens share, each written once", () => {
  // Every file of the page's components, by its path under src/ui.
  const files = listFiles("src/ui").filter((file) => file.endsWith(".ts") || file.endsWith(".tsx"));
  const textOfFile = (file: string): string => readText("src/ui/" + file);

  // Found by the task's own end-to-end run (e2e/settings.spec.ts, theQuickRepliesEditorKeepsHisList, in chromium-desktop: Remove
  // stayed `disabled`, `aria-busy`, for the click's 20 s). An effect runs a frame or more after its drawing. A drawing made in the
  // last moments of a wait reads, of core, that its controls wait, and is drawn so; by its effect the wait is over, core says that
  // nothing is left, and the effect, which has just cleared the timer of the drawing before, sets none: the controls stood
  // drawn waiting, and taking nothing, until something else drew the screen. As each of the seven screens had it written out.
  it("aDrawingThatDrewAWaitIsDrawnAgainThoughTheWaitWasOverByItsEffect", () => {
    // What the effect sets its timer for: `drawnWaiting` is what core said in the drawing, `left` what it says in the effect.
    // The wait still runs: its time is waited out, whatever the drawing read.
    expect([settleIn(true, 120), settleIn(false, 120), settleIn(true, 1)]).toEqual([120, 120, 1]);
    // Nothing waited in the drawing and nothing waits now: no timer, and no drawing.
    expect(settleIn(false, null)).toBeNull();
    // Drawn waiting, and the wait was over by the effect: drawn again at once.
    expect(settleIn(true, null)).toBe(0);
  });

  it("theOneHookDrawsAScreenAgainOnceAWaitHasHadItsTime", () => {
    // Held whole and as one string (W4's residual round, E7), since each of its parts alone leaves a control drawn waiting
    // until something else draws the screen: a count that the drawing reads; core asked in the drawing whether anything waits,
    // once the screen has told it of the drawing; an effect with NO list of inputs, so that each drawing asks core anew for what
    // is left of the wait, in the effect, and sets the timer for it, or for a drawing at once where the drawing drew a wait that is
    // over by then (settleIn); and the timer, which moves the count and is cleared with the drawing it was set by.
    expect(textOfFile("look/useSettled.ts")).toContain("export function useSettled(left: () => number | null): void {\n  const settled = useSignal(0);\n"
      + "  void settled.value;\n  const drawnWaiting = left() !== null;\n  useEffect(() => {\n    const ms = settleIn(drawnWaiting, left());\n"
      + "    if (ms === null) return undefined;\n"
      + "    const timer = window.setTimeout(() => {\n      settled.value += 1;\n    }, ms);\n    return () => window.clearTimeout(timer);\n  });\n}\n");
    // Each caller asks only after it has told core of the drawing, so that the hook reads, in the drawing, the wait the drawing shows.
    for (const [file, told] of [["health/HealthScreen.tsx", "acks.drew("], ["history/HistoryScreen.tsx", "writes.drew(view);"],
      ["history/HistoryScreen.tsx", "undo.drawn(hidden);"], ["settings/SettingsScreen.tsx", "editor.drawn(settings.quick_replies);"],
      ["health/ReviewScreen.tsx", "asked.drawn(hidden);"], ["health/Reload.tsx", "asked.drawn(hidden);"],
      ["item/Strip.tsx", "const heldMs = stripHeldMs(place.current, read);"], ["side/FleetScreen.tsx", "const turned = turn.drew(alone, now());"],
      ["side/DetailParts.tsx", "const came = useMemo(() => new Came(now), []);"]] as const) {
      const text = textOfFile(file);
      expect(text.indexOf(told), file + " " + told).toBeGreaterThan(-1);
      expect(text.indexOf(told), file + " " + told).toBeLessThan(text.indexOf("useSettled("));
    }
    // Each screen that waits calls it once, with core's own answer of how long is left.
    const callers: [string, string][] = [
      ["health/HealthScreen.tsx", "useSettled(() => acks.waitsFor());"],
      ["health/Reload.tsx", "useSettled(() => asked.waitsFor());"],
      ["health/ReviewScreen.tsx", "useSettled(() => asked.waitsFor());"],
      ["history/HistoryScreen.tsx", "useSettled(() => {\n    const lefts = [writes.waitsFor(), undo.waitsFor()].filter((left): left is number => left !== null);\n"
        + "    return lefts.length === 0 ? null : Math.min(...lefts);\n  });"],
      ["item/Strip.tsx", "useSettled(() => (waitMs > 0 ? waitMs : null));"],
      ["settings/SettingsScreen.tsx", "useSettled(() => (editor === null ? null : editor.waitsFor()));"],
      // A side screen that has just come, since 2026-12-06: it takes no press for its settle time (core's Came; the README's "One pane over both columns").
      ["side/DetailParts.tsx", "useSettled(() => came.waitsFor());"],
      // The Fleet's rows, since 2026-12-06: they wait once the list's pane has turned between its two boxes (core's ListTurn; the README's "One pane over both columns").
      ["side/FleetScreen.tsx", "useSettled(() => turn.left(now()));"],
      ["side/PaneScreen.tsx", "useSettled(() => said.saysFor());"],
    ];
    for (const [file, call] of callers) {
      expect(textOfFile(file), file).toContain(call);
      expect(textOfFile(file).match(/useSettled\(/g), file).toHaveLength(1);
    }
    expect(files.filter((file) => /useSettled\(/.test(textOfFile(file)) && file !== "look/useSettled.ts")).toEqual(callers.map(([file]) => file));
    // No other file writes the count out. The stream's list does, by another rule: one timer for the earliest wait of its rows,
    // kept across the drawings between, which the hook's timer, set anew at each, is not.
    expect(files.filter((file) => textOfFile(file).includes("settled.value += 1"))).toEqual(["look/useSettled.ts", "stream/StreamScreen.tsx"]);
  });

  it("aStatesAttributeIsWrittenByOneFunction", () => {
    // `true` while the state holds, and no attribute otherwise: never `false`, which the sheets' selectors would read as set.
    expect([flag(true), flag(false)]).toEqual(["true", undefined]);
    expect(files.filter((file) => /function flag\(/.test(textOfFile(file)))).toEqual(["side/SessionRow.tsx"]);
    expect(textOfFile("side/SessionRow.tsx")).toContain('export function flag(on: boolean): "true" | undefined {\n  return on ? "true" : undefined;\n}\n');
    // Every file that calls it takes it from there.
    const users = files.filter((file) => file !== "side/SessionRow.tsx" && /[^.\w]flag\(/.test(textOfFile(file)));
    expect(users.length).toBeGreaterThanOrEqual(21);
    for (const file of users) expect(textOfFile(file), file).toMatch(/^import \{ (?:\w+, )*flag(?:, \w+)* \} from "(?:\.\.\/side|\.)\/SessionRow";$/m);
  });
});

describe("the app's root (3.2, 4.15)", () => {
  const shell = readText("src/ui/App.tsx");

  it("theRootIsTheAppWithItsThreeAttributesAndCovered", () => {
    const root = /<div class="app" data-testid="app" [^\n]*>\n/.exec(shell)?.[0] ?? "";
    for (const attribute of ["data-phase={phase}", "data-layout={layout.value}", "data-route={shown}", 'data-covered={covered.value ? "true" : undefined}'])
      expect(root, attribute).toContain(attribute);
    // And the size of type the page is read at (S6.2), which the panel's sheet selects on: `large` from 200% text.
    expect(root).toContain("data-type={type.value}");
    // And that the inspector is drawn (S11), by which the sheet gives the fourth pane its column: said only while the root draws that pane.
    expect(root).toContain('data-inspector={inspector === false ? undefined : "true"}');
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

  // The freshness line is the frame's on a paired page, and the pairing
  // screen's otherwise, which places it at its top: once, wherever it is.
  // And once more as the bar of an item's page holds it in one column, its
  // dot and one word (J116), which the item's screen is handed for its bar
  // and a chat's: there the frame hands that screen no room for the line.
  it("theFreshnessLineIsHandedToTheFrameAndToThePairingScreen", () => {
    expect(shell).toContain("<Frame notices={notices} layout={layout.value} route={route.value} freshness={freshness} failed={failed} strip={strip} stream={stream} beside={beside} streamTitle={streamTitle} history={historyList} health={healthDetail} review={reviewOver} settings={settingsDetail} item={item} side={side} fleet={fleet} fleetNav={fleetNav} inspector={inspector} inspectorToggle={inspectorToggle} navToggle={navToggle} />");
    expect(shell).toContain("{pairing && <PairScreen app={app} freshness={freshness} />}");
    expect(shell.match(/freshness=\{freshness\}/g)).toHaveLength(2);
    expect(shell).toContain('const single = layout.value === "one";');
    expect(shell).toContain("const status = framed && single && <FreshnessLine app={app} now={now} timeZone={timeZone} onOpen={openHealth} bar />;");
    expect(shell.match(/<FreshnessLine /g)).toHaveLength(2);
    expect(shell.match(/status=\{status\}/g)).toHaveLength(1);
    expect(shell).toContain("pinned={pinned} room={room} status={status} keys={itemKeys}");
  });

  // J116 (John's ruling of 2026-12-02: "On an item page the tab bar is not
  // drawn (Back returns to the list, where it is)"). The root says that an
  // item's page is in front, `data-pushed`, in one column, on the item's
  // route, while the item's screen is drawn there, which has Back in its bar
  // and a chat's the same, and no side screen stands over it: a side screen
  // is the one every route draws, with the navigation under it. The sheet
  // draws no navigation under a root that says so (sheets.test.ts).
  it("theRootSaysThatAnItemsPageIsInFrontInOneColumn", () => {
    expect(shell).toContain('const pushed = single && shown === "item" && item !== false && top === null;');
    expect(shell).toContain("const top = sideScreenOf(entry.value);");
    expect(shell.match(/data-pushed=/g)).toHaveLength(1);
    expect(shell).toContain('data-pushed={pushed ? "true" : undefined}>');
    // The item's screen is drawn only on a paired page with a session, and is the one thing the frame draws on that route in one column.
    expect(shell).toContain("const item = framed && session !== null && beganTag !== null && ((pinned: ComponentChildren, room?: ComponentChildren) => (");
    // Each screen it stands for has Back in its bar, always: the item's and the chat's.
    expect(readText("src/ui/item/ItemBar.tsx")).toContain('<Button variants={["icon", "quiet"]} icon="back" name={L.inbox} testid="item-back" onClick={props.onBack} />');
    expect(readText("src/ui/chat/ChatBar.tsx")).toContain('<Button variants={["icon", "quiet"]} icon="back" name={L.inbox} testid="chat-back" onClick={onBack} />');
  });

  // The pairing screen is the root's own child and its own scroller (.pair):
  // the root wraps it in no scroller of its own, which would add the bottom
  // inset a second time from 700 and none under it.
  it("thePairingScreenIsTheRootsOwnChild", () => {
    const drawn = shell.slice(shell.indexOf('<div class="app" '));
    expect(drawn).not.toContain('class="scroll');
    expect(drawn).toMatch(/\n      \{pairing && <PairScreen app=\{app\} freshness=\{freshness\} \/>\}\n/);
  });

  // The theme's controller goes to Settings' screen, which holds its setting
  // (test/ui/settings.test.ts); the frame is handed none of it.
  it("theThemeIsHandedToSettingsScreen", () => {
    expect(shell).toContain("export function App({ app, theme, nav, notices, screen, now, timeZone }: AppProps) {");
    expect(shell.match(/theme=\{theme\}/g)).toHaveLength(1);
    expect(shell).toContain("<SettingsScreen app={app} session={session} theme={theme} hidden={covered.value} now={now} timeZone={timeZone} dispatch={dispatch} />");
    expect(readText("src/ui/Frame.tsx")).not.toMatch(/\btheme\b|ThemeSetting|ThisDevice/);
  });

  // The one notice board, which the page's start makes over the browser's
  // timers, goes to the frame, which draws its line; the root draws none.
  it("theNoticeBoardIsHandedToTheFrame", () => {
    expect(shell.match(/notices=\{notices\}/g)).toHaveLength(1);
    expect(shell).not.toMatch(/<Notice\b|new NoticeBoard/);
    const main = readText("src/main.tsx");
    expect(main.match(/new NoticeBoard\(/g)).toHaveLength(1);
    expect(main).toMatch(/const notices = new NoticeBoard\(\{ setTimeout: [^\n]*, clearTimeout: [^\n]* \}\);\n/);
    expect(main).toContain("render(<App app={app} theme={theme} nav={nav} notices={notices} screen={screen} now={now} timeZone={timeZone} />, root);");
    expect(main.indexOf("new NoticeBoard(")).toBeLessThan(main.indexOf("render(<App "));
  });
});
