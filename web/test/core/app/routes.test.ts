// Routes, what history.state may keep, the title and the layout by width (the
// design, section 8: E16, D17, P9). A path names a root or an opaque tag and
// nothing else; history.state keeps the four identifiers of C0.5 and a
// screen's own number, each checked before it is kept, and never a word; the
// title is the client's own words and a count; and a window's width gives one
// of three layouts. The words planted in the second test are what a session or
// John might have written: none of them may come back.
import { describe, expect, it } from "vitest";
import { layoutFor } from "../../../src/core/app/layout";
import { cleanHistoryState, pageTitle, parseRoute, routePath } from "../../../src/core/app/routes";

describe("routes", () => {
  it("a path names a root or an opaque tag, and nothing else (E16)", () => {
    expect(parseRoute("/")).toEqual({ name: "stream" });
    for (const name of ["stream", "history", "fleet", "health", "settings", "pair"] as const) {
      expect(parseRoute("/" + name)).toEqual({ name });
      expect(routePath({ name })).toBe("/" + name);
    }
    expect(parseRoute("/item/4eb450bb3e22b520")).toEqual({ name: "item", tag: "4eb450bb3e22b520" });
    expect(routePath({ name: "item", tag: "4eb450bb3e22b520" })).toBe("/item/4eb450bb3e22b520");
    for (const bad of ["/item/4EB450BB3E22B520", "/item/4eb450bb3e22b52", "/item/4eb450bb3e22b520/", "/item/qna:2b3b5c56de32", "/item/",
                       "/stream/", "/Stream", "/v1/sync", "/assets/a.js", "", "stream", "/item/4eb450bb3e22b520?x=1"]) expect(parseRoute(bad), bad).toBeNull();
  });

  it("a name every object inherits is no root, and item alone is no route", () => {
    for (const bad of ["/constructor", "/__proto__", "/toString", "/item", "//", "/ ", "/stream\n"]) expect(parseRoute(bad), JSON.stringify(bad)).toBeNull();
  });
});

describe("what history.state keeps", () => {
  it("history.state keeps identifiers and a number, and drops every word (D17, P9)", () => {
    const ids = { v: 1, item_id: "stq:nix-steward:nix-4", session_id: "48d63b54-1793914207", steward: "nix-steward", topic: "dev-fleet", scroll: 120 };
    expect(cleanHistoryState(ids)).toEqual(ids);
    expect(cleanHistoryState({ item_id: "Shall I pin nixpkgs?", session_id: "ares pipeline", steward: "nix", topic: "Dev Fleet", scroll: -1,
                               ask: "Shall I?", title: "ares-pipeline", draft: "yes but", q: "search words", text: "x" })).toEqual({ v: 1 });
    expect(cleanHistoryState({ scroll: 1.5 })).toEqual({ v: 1 });
    for (const raw of [null, undefined, "stream", 7, []]) expect(cleanHistoryState(raw)).toEqual({ v: 1 });
  });

  it("a dropped key is absent, each key is judged alone, and v is 1 whatever was kept", () => {
    const dropped = cleanHistoryState({ v: "Shall I?", item_id: "Shall I pin nixpkgs?", session_id: 7, steward: null, topic: ["dev-fleet"], scroll: "120", ask: "Shall I?" });
    expect(Object.keys(dropped)).toEqual(["v"]);
    expect(dropped.v).toBe(1);
    expect(cleanHistoryState({ item_id: "qna:2b3b5c56de32", topic: "Dev Fleet", scroll: 0, draft: "yes but" })).toStrictEqual({ v: 1, item_id: "qna:2b3b5c56de32", scroll: 0 });
    expect(cleanHistoryState({ scroll: Number.MAX_SAFE_INTEGER + 1 })).toStrictEqual({ v: 1 });
    expect(cleanHistoryState({ scroll: Number.NaN })).toStrictEqual({ v: 1 });
  });

  it("an identifier is read from the object's own keys, never from what it inherits", () => {
    const inherited: unknown = Object.create({ item_id: "qna:2b3b5c56de32", scroll: 120 });
    expect(cleanHistoryState(inherited)).toStrictEqual({ v: 1 });
  });
});

describe("the title", () => {
  it("the title is the client's own words and a count", () => {
    expect([pageTitle(null, false), pageTitle(9, false), pageTitle(9, true)]).toEqual(["Inbox", "Inbox (9)", "Positron item"]);
  });

  it("a Positron item's screen has its title before any count is known, and no count reads without one", () => {
    expect([pageTitle(null, true), pageTitle(0, true), pageTitle(0, false)]).toEqual(["Positron item", "Positron item", "Inbox"]);
  });
});

describe("the layout", () => {
  it("three layouts by width (section 8)", () => {
    expect([0, 320, 390, 699].map(layoutFor)).toEqual(["one", "one", "one", "one"]);
    expect([700, 1099].map(layoutFor)).toEqual(["two", "two"]);
    expect([1100, 1440].map(layoutFor)).toEqual(["three", "three"]);
  });

  it("a width between two whole pixels falls on its own side, and no width at all is one column", () => {
    expect([699.5, 1099.5, Number.NaN].map(layoutFor)).toEqual(["one", "two", "one"]);
  });
});
