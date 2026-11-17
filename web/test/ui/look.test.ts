// The frame's own parts (the look-and-feel addendum, 3.2, 4.10, 4.15 and 11):
// the root heading, each pane as a bar over its one scroller, the freshness
// line with its dot, and the cover; and the button (4.1), which every later
// screen's controls are; the theme's setting (2.2, 4.7); and the pairing
// screens and this device, drawn with the classes of the look (4.3 to 4.5).
// Each is a function of its props that calls no hook, read through `expand`;
// the app's root and the pairing screens keep listeners and refs, so what
// they draw is read from their text. How they are laid out is the sheet's,
// and test/policy/sheets.test.ts's.
import { h } from "preact";
import { describe, expect, it } from "vitest";
import type { InboxApp } from "../../src/core/app/inboxApp";
import type { Layout } from "../../src/core/app/layout";
import type { Route } from "../../src/core/app/routes";
import type { ThemeController } from "../../src/core/app/theme";
import { Cell } from "../../src/core/observe";
import type { Theme } from "../../src/core/store/settings";
import { Frame } from "../../src/ui/Frame";
import { Freshness } from "../../src/ui/FreshnessLine";
import { Button } from "../../src/ui/look/Button";
import { RootHeading } from "../../src/ui/look/RootHeading";
import { PairFailed } from "../../src/ui/pair/PairScreen";
import { ThemeSetting } from "../../src/ui/settings/ThemeSetting";
import { ThisDevice } from "../../src/ui/settings/ThisDevice";
import { settle } from "../support/clock";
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

// The theme's controller as the frame uses it: the cell of the choice, and
// `choose`, which here keeps what was chosen in `chosen` and ends as `kept` does.
function themeOf(theme: Theme, chosen: Theme[] = [], kept: () => Promise<void> = () => Promise.resolve()): ThemeController {
  const choose = (choice: Theme): Promise<void> => {
    chosen.push(choice);
    return kept();
  };
  return { theme: new Cell<Theme>(theme), choose } as unknown as ThemeController;
}

// The theme of a frame whose test does not turn on it.
const theme = themeOf("system");

function frame(layout: Layout, route: Route): El[] {
  return expand(Frame({ app, theme, layout, route, freshness: line })) as El[];
}

// The line of a pairing that failed on a paired page, as the app hands it to the frame.
const FAILED = "Pairing failed: codes differ";
function failedFrame(layout: Layout, route: Route): El[] {
  return expand(Frame({ app, theme, layout, route, freshness: line, failed: h(PairFailed, { line: FAILED }) })) as El[];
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
    const WITH = ["bar", "freshness", "quote failed", "scroll scroll--last"], WITHOUT = ["bar", "scroll scroll--last"];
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
        // The line is drawn once, as the pairing screens draw it: a quote in the danger tone, which a reader hears.
        const alert = byTestId(drawn, "pair-failed");
        expect([alert.tag, alert.props.class, alert.props["data-tone"], alert.props.role, textOf(alert)], layout).toEqual(["p", "quote failed", "danger", "alert", FAILED]);
        // Its pane is the list, or the one pane there is; and it is the pane's own child, not a thing that scrolls away.
        const pane = layout === "one" ? drawn[0]! : byTestId(drawn, "list");
        expect(pane.children.indexOf(alert), layout + " " + route.name).toBe(2);
        expect(all(all(drawn, (el) => String(el.props.class).split(" ").includes("scroll")), (el) => el === alert), layout).toEqual([]);
      }
    }

    // With no failure the app hands the frame nothing, and no pane gains a part.
    for (const nothing of [false, null, undefined]) {
      const drawn = expand(Frame({ app, theme, layout: "three", route: { name: "fleet" }, freshness: line, failed: nothing })) as El[];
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

  // On Settings the detail holds the theme's setting and, under it, this
  // device (2.2). The setting shows the controller's choice; a choice goes to
  // the controller, and one the store could not keep is dropped: the page
  // stays as chosen, and the next load reads the store.
  it("settingsHoldsTheThemesSettingOverThisDevice", async () => {
    for (const layout of ["one", "two", "three"] as const) {
      const chosen: Theme[] = [];
      const drawn = expand(Frame({ app, theme: themeOf("dark", chosen), layout, route: { name: "settings" }, freshness: line })) as El[];
      const [scroller] = all([byTestId(drawn, "detail")], (el) => el.props.class === "scroll scroll--last");
      expect((scroller!.children as El[]).map((child) => child.props["data-testid"]), layout).toEqual(["theme-setting", "this-device"]);
      const pressed = (id: string): unknown => byTestId(drawn, id).props["aria-pressed"];
      expect([pressed("theme-system"), pressed("theme-light"), pressed("theme-dark")], layout).toEqual(["false", "false", "true"]);
      (byTestId(drawn, "theme-system").props.onClick as (event: unknown) => void)({});
      expect(chosen, layout).toEqual(["system"]);
    }
    // Off Settings no pane holds the setting.
    expect(all(frame("three", { name: "fleet" }), (el) => el.props["data-testid"] === "theme-setting")).toEqual([]);

    // A choice the store could not keep rejects in the controller, and nothing
    // of it is left unhandled: Vitest fails a run that leaves a rejection so.
    const chosen: Theme[] = [];
    const failing = themeOf("system", chosen, () => Promise.reject(new Error("the settings could not be written")));
    const drawn = expand(Frame({ app, theme: failing, layout: "two", route: { name: "settings" }, freshness: line })) as El[];
    expect((byTestId(drawn, "theme-light").props.onClick as (event: unknown) => void)({})).toBeUndefined();
    await settle();
    expect(chosen).toEqual(["light"]);
    expect(readText("src/ui/Frame.tsx")).toMatch(/theme\.choose\(choice\)\.catch\(/);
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

  // The freshness line is the frame's on a paired page, and the pairing
  // screen's otherwise, which places it at its top: once, wherever it is.
  it("theFreshnessLineIsHandedToTheFrameAndToThePairingScreen", () => {
    expect(shell).toContain("<Frame app={app} theme={theme} layout={layout.value} route={route.value} freshness={freshness} failed={failed} />");
    expect(shell).toContain("{pairing && <PairScreen app={app} freshness={freshness} />}");
    expect(shell.match(/freshness=\{freshness\}/g)).toHaveLength(2);
    expect(shell.match(/<FreshnessLine /g)).toHaveLength(1);
  });

  // The pairing screen is the root's own child and its own scroller (.pair):
  // the root wraps it in no scroller of its own, which would add the bottom
  // inset a second time from 700 and none under it.
  it("thePairingScreenIsTheRootsOwnChild", () => {
    const drawn = shell.slice(shell.indexOf('<div class="app" '));
    expect(drawn).not.toContain('class="scroll');
    expect(drawn).toMatch(/\n      \{pairing && <PairScreen app=\{app\} freshness=\{freshness\} \/>\}\n/);
  });

  // The theme's controller goes to the frame, whose Settings pane holds its setting.
  it("theThemeIsHandedToTheFrame", () => {
    expect(shell).toContain("export function App({ app, theme, now, timeZone }: AppProps) {");
    expect(shell.match(/theme=\{theme\}/g)).toHaveLength(1);
  });
});
