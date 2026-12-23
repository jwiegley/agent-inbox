// The icons (the look-and-feel addendum, section 9): a table of shapes on a
// 24 by 24 grid, the one function that draws them, and the reader the tests
// of every component see a drawn tree through (test/support/vnode.ts).
import { Fragment, h } from "preact";
import { describe, expect, it } from "vitest";
import { Icon } from "../../src/ui/Icon";
import { ICON_NAMES, ICONS } from "../../src/ui/icons";
import { readText } from "../support/node";
import { all, byTestId, expand, textOf } from "../support/vnode";
import type { El } from "../support/vnode";

const NAMES = ["mark", "nav-inbox", "nav-history", "nav-fleet", "nav-health", "nav-settings", "kind-poll", "kind-yesno", "kind-chat", "kind-notice", "kind-survey",
  "reply", "chat", "pane", "undo", "copy", "filter", "search", "more", "back", "up", "down", "disclose", "send", "close", "add", "check", "clock", "offline",
  "update", "alarm", "sort", "inspector", "window", "key", "sidebar", "flag"];

describe("the icons", () => {
  it("theTableHoldsExactlyTheAddendumsNames", () => {
    expect(NAMES).toHaveLength(37);
    expect([...ICON_NAMES]).toEqual(NAMES);
    expect(Object.keys(ICONS).sort()).toEqual([...NAMES].sort());
  });

  it("everyIconHasShapesInsideTheGrid", () => {
    for (const name of ICON_NAMES) {
      const shapes = ICONS[name];
      expect(shapes.length, name).toBeGreaterThan(0);
      for (const s of shapes) {
        const numbers = s.t === "path" ? (s.d.match(/-?\d*\.?\d+/g) ?? []).map(Number) : Object.values(s).filter((v): v is number => typeof v === "number");
        if (s.t === "path") expect(s.d, name).toMatch(/^M[MLHVCQAZ0-9. ]+$/);              // absolute commands only: every number is a place on the grid, a radius or a flag
        expect(numbers.length, name).toBeGreaterThan(0);
        for (const n of numbers) { expect(n, name).toBeGreaterThanOrEqual(0); expect(n, name).toBeLessThanOrEqual(24); }
      }
    }
    expect(ICONS.sort.map((s) => s.part)).toEqual(["up", "down"]);
  });

  it("theOneFunctionDrawsAnSvgOfShapesInTheCurrentColour", () => {
    for (const name of ICON_NAMES) {
      const [svg] = expand(Icon({ name })) as [El];
      expect([svg.tag, svg.props], name).toEqual(["svg", { class: "icon", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "1.75",
        "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true", "data-icon": name }]);
      expect(svg.children.length, name).toBe(ICONS[name].length);
      for (const child of svg.children as El[]) {
        expect(["path", "circle", "rect", "line"], name).toContain(child.tag);
        expect(child.children, name).toEqual([]);
        for (const [key, value] of Object.entries(child.props)) {
          expect(["d", "cx", "cy", "r", "x", "y", "width", "height", "rx", "x1", "y1", "x2", "y2", "fill", "data-part"], name).toContain(key);
          if (key === "fill") expect(value, name).toBe("currentColor");
        }
      }
    }
    expect((expand(Icon({ name: "back", size: "nav" }))[0] as El).props.class).toBe("icon icon--nav");
    expect((expand(Icon({ name: "more" }))[0] as El).children.every((c) => (c as El).props.fill === "currentColor")).toBe(true);
  });

  // Each shape of the table becomes its own element, with the attributes the
  // table gives it and no other: a rectangle's size under SVG's names, its
  // corner when it has one, the fill of a filled shape, the part of a shape
  // that a sheet may pick by.
  it("eachShapeIsDrawnWithItsOwnAttributes", () => {
    const drawn = (name: (typeof ICON_NAMES)[number]): El[] => (expand(Icon({ name }))[0] as El).children as El[];
    expect(drawn("mark")).toEqual([
      { tag: "path", props: { d: "M4 10V18H20V10" }, children: [] },
      { tag: "line", props: { x1: 8, y1: 14, x2: 16, y2: 14 }, children: [] },
    ]);
    expect(drawn("inspector")).toEqual([
      { tag: "rect", props: { x: 3.5, y: 4.5, width: 17, height: 15, rx: 2 }, children: [] },
      { tag: "rect", props: { x: 14.5, y: 4.5, width: 6, height: 15, rx: 2, fill: "currentColor" }, children: [] },
    ]);
    expect(drawn("kind-notice")).toEqual([
      { tag: "circle", props: { cx: 12, cy: 12, r: 8.5 }, children: [] },
      { tag: "line", props: { x1: 12, y1: 11, x2: 12, y2: 16.5 }, children: [] },
      { tag: "circle", props: { cx: 12, cy: 7.75, r: 0.5, fill: "currentColor" }, children: [] },
    ]);
    expect(drawn("sort")).toEqual([
      { tag: "path", props: { d: "M12 4.5L16 10H8Z", fill: "currentColor", "data-part": "up" }, children: [] },
      { tag: "path", props: { d: "M12 19.5L8 14H16Z", fill: "currentColor", "data-part": "down" }, children: [] },
    ]);
    // A shape with no fill, no part and no corner has no such attribute at all.
    for (const name of ICON_NAMES)
      for (const child of drawn(name)) expect(Object.values(child.props), name).not.toContain(undefined);
    expect((expand(Icon({ name: "kind-poll", size: "tag" }))[0] as El).props.class).toBe("icon icon--tag");
  });

  it("anIconIsDataNotMarkup", () => {
    expect(readText("src/ui/icons.ts")).not.toMatch(/[<>]|xlink|href|url\(/);
    expect(readText("src/ui/Icon.tsx")).not.toMatch(/<use|xlink|href|<img|<image|useState|useEffect|useRef/);
  });
});

describe("the reader of a drawn tree", () => {
  it("expandCallsComponentsAndDropsNothingThatIsDrawn", () => {
    const Inner = () => h("i", null, "d");
    const tree = h(Fragment, null, "a", 7, null, false, h("b", { "data-testid": "x" }, "c"), h(Inner, null));
    const nodes = expand(tree);
    expect(nodes).toStrictEqual(["a", "7", { tag: "b", props: { "data-testid": "x" }, children: ["c"] }, { tag: "i", props: {}, children: ["d"] }]);
    expect(textOf(nodes)).toBe("a7cd");
    expect(byTestId(nodes, "x").tag).toBe("b");
  });

  it("whatIsNotDrawnGivesNothingAndAnArrayGivesItsMembersInOrder", () => {
    for (const nothing of [null, undefined, true, false]) expect(expand(nothing), String(nothing)).toEqual([]);
    expect(expand("a")).toEqual(["a"]);
    expect(expand(0)).toEqual(["0"]);
    expect(expand(["a", [1, null, "b"], h("p", null)])).toStrictEqual(["a", "1", "b", { tag: "p", props: {}, children: [] }]);
    // A component is called with its props, and what it returns is expanded in its place.
    const Twice = (props: { word: string }) => [props.word, h("em", { class: "k" }, props.word, "!")];
    expect(expand(h("p", { id: "p" }, h(Twice, { word: "x" })))).toStrictEqual([
      { tag: "p", props: { id: "p" }, children: ["x", { tag: "em", props: { class: "k" }, children: ["x", "!"] }] },
    ]);
    // What Preact would not draw as an element or as text is no tree: it is refused, not passed over.
    expect(() => expand({ tag: "p" })).toThrow();
    expect(() => expand(() => "a")).toThrow();
  });

  it("aPropGivenAsUndefinedIsAPropNotGiven", () => {
    expect(expand(h("p", { id: undefined, class: "k", hidden: false, title: null }))).toStrictEqual([
      { tag: "p", props: { class: "k", hidden: false, title: null }, children: [] },
    ]);
  });

  it("allFindsAtAnyDepthInDocumentOrderAndByTestIdFindsTheOne", () => {
    const nodes = expand(h("ul", { "data-testid": "list" },
      h("li", { "data-testid": "one" }, "a", h("b", { "data-testid": "deep" }, "b")),
      h("li", { "data-testid": "two" }, "c"),
      h("li", { "data-testid": "two" }, "d")));
    expect(all(nodes, () => true).map((el) => el.tag)).toEqual(["ul", "li", "b", "li", "li"]);
    expect(all(nodes, (el) => el.tag === "li").map((el) => textOf(el))).toEqual(["ab", "c", "d"]);
    expect(all(nodes, (el) => el.tag === "table")).toEqual([]);
    expect(byTestId(nodes, "deep").tag).toBe("b");
    expect(textOf(byTestId(nodes, "list"))).toBe("abcd");
    expect(() => byTestId(nodes, "none")).toThrow(/none/);
    expect(() => byTestId(nodes, "two")).toThrow(/two/);
    expect(textOf("a")).toBe("a");
    expect(textOf([])).toBe("");
  });
});
