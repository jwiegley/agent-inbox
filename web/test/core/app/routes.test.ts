// Routes, what history.state may keep, the title and the layout by width (the
// design, section 8: E16, D17, P9). A path names a root or an opaque tag and
// nothing else; history.state keeps the four identifiers of C0.5, the
// client's own word for a screen and a screen's own number, each checked
// before it is kept, and never a word of a session's or John's; the
// title is the client's own words and a count; and a window's width gives one
// of three layouts. The words planted in the second test are what a session or
// John might have written: none of them may come back.
import { describe, expect, it } from "vitest";
import { fullPane, layoutOf, THREE_FROM_EM, THREE_QUERY, TWO_FROM_EM, TWO_QUERY } from "../../../src/core/app/layout";
import { cleanHistoryState, listStep, pageTitle, parseRoute, passAt, passOwed, passStep, positronInFront, pushRoute, pushScreen, pushStep, pushedOver, replaceWhenPaired,
  replaceWithPath, routePath, routeToldByWorker, toldStep, wayBack } from "../../../src/core/app/routes";
import type { HistoryPort, HistoryState, PassAt, Route } from "../../../src/core/app/routes";
import { listFiles, readText } from "../../support/node";

// A history that records what is written to it, each call as [how, state, unused, url].
function recordedHistory(state: unknown): { history: HistoryPort; calls: unknown[][] } {
  const calls: unknown[][] = [];
  return {
    calls,
    history: {
      state,
      pushState: (...args) => void calls.push(["push", ...args]),
      replaceState: (...args) => void calls.push(["replace", ...args]),
    },
  };
}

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

  // What W2 needs of the state (its plan's row N4): which screen an identifier is for.
  // And W5's row N3: the router review, pushed over Health, is the third word, and names no identifier.
  it("the state's view is one of the client's three words", () => {
    const pane = { v: 1, item_id: "qna:2b3b5c56de32", session_id: "48d63b54-1793914207", view: "pane" };
    expect(cleanHistoryState(pane)).toEqual(pane);
    expect(cleanHistoryState({ v: 1, view: "session" })).toEqual({ v: 1, view: "session" });
    expect(cleanHistoryState({ v: 1, view: "review" })).toEqual({ v: 1, view: "review" });
    expect(cleanHistoryState({ v: 1, view: "reviews" })).toEqual({ v: 1 });
    for (const view of ["Pane", "chat", "ares pipeline", "Review", "review ", 7, null]) expect(cleanHistoryState({ v: 1, view })).toEqual({ v: 1 });
    // The review is a screen pushed over another, as the pane and the session are.
    expect(pushedOver(cleanHistoryState({ view: "review" }))).toBe(true);
  });

  it("a view that is dropped is absent, and one that is inherited is none", () => {
    expect(cleanHistoryState({ view: "pane " })).toStrictEqual({ v: 1 });
    expect(cleanHistoryState({ view: ["pane"] })).toStrictEqual({ v: 1 });
    expect(cleanHistoryState(Object.create({ view: "pane" }) as unknown)).toStrictEqual({ v: 1 });
    expect(cleanHistoryState({ view: "session", scroll: 0, ask: "Shall I?" })).toStrictEqual({ v: 1, view: "session", scroll: 0 });
  });

  // The chat plan's row X2: a chat opened over an item's screen says so, by the client's own word, so that Next
  // and Done for now in it go back to the item.
  it("the state's from is the client's one word", () => {
    const over = { v: 1, item_id: "chat:e6f7a8b9-1794060000", from: "item" };
    expect(cleanHistoryState(over)).toEqual(over);
    for (const from of ["Item", "stream", "archive-migrate", 7, null]) expect(cleanHistoryState({ v: 1, from })).toEqual({ v: 1 });
  });

  it("a from that is dropped is absent, and one that is inherited is none", () => {
    expect(cleanHistoryState({ from: "item " })).toStrictEqual({ v: 1 });
    expect(cleanHistoryState({ from: ["item"] })).toStrictEqual({ v: 1 });
    expect(cleanHistoryState(Object.create({ from: "item" }) as unknown)).toStrictEqual({ v: 1 });
    expect(cleanHistoryState({ from: "item", view: "pane", scroll: 0, ask: "Shall I?" })).toStrictEqual({ v: 1, view: "pane", from: "item", scroll: 0 });
    // The word says where a screen was opened from and nothing of the way back, which the item's id and the view decide.
    expect([wayBack(cleanHistoryState({ from: "item" })), wayBack(cleanHistoryState({ item_id: "chat:e6f7a8b9-1794060000", from: "item" }))]).toEqual(["stream", "back"]);
  });
});

// The only three callers of pushState and replaceState under src (the policy
// tests' scanTitleAndHistory): the page's shell hands in the browser's history.
describe("what the page writes to the browser's history", () => {
  it("aNewEntryIsARoutesPathAndAStateThatHoldsNothing (P9)", () => {
    const { history, calls } = recordedHistory({ v: 1, item_id: "qna:2b3b5c56de32", ask: "Shall I?" });
    pushRoute(history, { name: "fleet" });
    pushRoute(history, { name: "item", tag: "4eb450bb3e22b520" });
    expect(calls).toStrictEqual([["push", { v: 1 }, "", "/fleet"], ["push", { v: 1 }, "", "/item/4eb450bb3e22b520"]]);
  });

  // The pre-flight's ruling on N4: a screen pushed over another is an entry
  // too, and its state goes through the same cleaning as one read back.
  it("aScreenPushedIsARoutesPathAndAStateThatWasCleaned (P9)", () => {
    const { history, calls } = recordedHistory({ v: 1, item_id: "qna:4a5b6c7d8e9f", scroll: 120 });
    const route = { name: "item", tag: "4eb450bb3e22b520" } as const;
    pushScreen(history, route, { v: 1, item_id: "qna:2b3b5c56de32" });
    pushScreen(history, route, { v: 1, item_id: "qna:2b3b5c56de32", session_id: "48d63b54-1793914207", view: "pane" });
    // Whatever else is handed in is dropped: a word, a view of another name, an identifier out of form.
    pushScreen(history, { name: "fleet" }, { v: 7, item_id: "Shall I pin nixpkgs?", session_id: "48d63b54-1793914207", view: "chat", ask: "Shall I?", title: "ares-pipeline" });
    pushScreen(history, { name: "stream" }, "Shall I?");
    pushScreen(history, { name: "stream" }, null);
    expect(calls).toStrictEqual([
      ["push", { v: 1, item_id: "qna:2b3b5c56de32" }, "", "/item/4eb450bb3e22b520"],
      ["push", { v: 1, item_id: "qna:2b3b5c56de32", session_id: "48d63b54-1793914207", view: "pane" }, "", "/item/4eb450bb3e22b520"],
      ["push", { v: 1, session_id: "48d63b54-1793914207" }, "", "/fleet"],
      ["push", { v: 1 }, "", "/stream"],
      ["push", { v: 1 }, "", "/stream"],
    ]);
  });

  // The fix wave's ruling R9 (the review's M29): a path names a root or an
  // opaque tag (P9), and the tag is checked where the path is made, not left
  // to every caller. A tag out of form, words a session wrote among them,
  // makes no path, and so no entry of the history.
  it("aTagOutOfFormMakesNoPathAndNoEntry (P9)", () => {
    const { history, calls } = recordedHistory(null);
    for (const tag of ["Retry the shard", "", "4EB450BB3E22B520", "4eb450bb3e22b52", "4eb450bb3e22b5200", "4eb450bb3e22b520/..", "4eb450bb3e22b520?ask=Shall+I", "../pair"]) {
      const route = { name: "item", tag } as const;
      expect(() => routePath(route), tag).toThrow(RangeError);
      expect(() => pushRoute(history, route), tag).toThrow("a tag out of form");
      expect(() => pushScreen(history, route, { v: 1, item_id: "qna:2b3b5c56de32" }), tag).toThrow("a tag out of form");
    }
    expect(calls).toStrictEqual([]);
    expect(routePath({ name: "item", tag: "4eb450bb3e22b520" })).toBe("/item/4eb450bb3e22b520");
  });

  it("theEntryInPlaceKeepsItsPathAndOnlyWhatAStateMayKeep (P9)", () => {
    const { history, calls } = recordedHistory({ item_id: "qna:2b3b5c56de32", ask: "Shall I?", scroll: 120, q: "search words" });
    replaceWithPath(history, "/pair");
    expect(calls).toStrictEqual([["replace", { v: 1, item_id: "qna:2b3b5c56de32", scroll: 120 }, "", "/pair"]]);
    const fresh = recordedHistory(null);
    for (const [given, written] of [["/stream", "/stream"], ["/", "/"], ["/pair#day6-mTEWr8OgGabwfPAjg", "/pair"], ["/stream?q=search%20words", "/stream"],
      ["/history?q=a#b", "/history"], ["/item/4eb450bb3e22b520#x?y", "/item/4eb450bb3e22b520"]] as const) {
      replaceWithPath(fresh.history, given);
      expect(fresh.calls.at(-1), given).toStrictEqual(["replace", { v: 1 }, "", written]);
    }
  });
});

// The screens' review, U9 (ruling Q18): what a push comes to on the page as
// it stands. The entry follows the pass (W7's Task 19, below), a drawing
// behind it: its path is the item's that the pass last showed while the
// item's own entry was in front. So the path shown is not the item in front
// in the drawing before the entry has followed, under a screen pushed over
// the item while the pass moves beneath it, and once the pass has ended; and
// a push to the path already shown is not always a push to the item already
// shown.
describe("what a push comes to", () => {
  const A = { name: "item", tag: "4eb450bb3e22b520" } as const, B = { name: "item", tag: "2805c8d5d9dfcc11" } as const;
  const OPEN = { v: 1, item_id: "qna:2b3b5c56de32" }, PANE = { v: 1, item_id: "qna:2b3b5c56de32", session_id: "48d63b54-1793914207", view: "pane" };
  const SESSION = { v: 1, session_id: "48d63b54-1793914207", view: "session" };
  // The entry in front, as the root reads its state: the page's first, which holds nothing, and the one a row's open wrote.
  const FIRST = cleanHistoryState(null), OPENED = cleanHistoryState(OPEN);

  it("aPushToAnotherPathIsANewEntryAndNoNewPass", () => {
    for (const front of [null, { tag: null }, { tag: A.tag }, { tag: B.tag }])
      for (const state of [OPEN, PANE])
        for (const entry of [FIRST, OPENED, cleanHistoryState(PANE)]) {
          expect(pushStep({ name: "stream" }, A, state, front, entry)).toEqual({ entry: true, newPass: false });
          expect(pushStep(B, A, state, front, entry)).toEqual({ entry: true, newPass: false });
        }
  });

  it("aPushToThePathShownWritesNothingWhileItsItemIsTheOneInFront", () => {
    expect(pushStep(A, A, OPEN, { tag: A.tag }, OPENED)).toEqual({ entry: false, newPass: false });
    expect(pushStep(A, A, OPEN, { tag: A.tag }, FIRST)).toEqual({ entry: false, newPass: false });
    // Before the item's screen has said what it shows, nothing is known to have moved on.
    expect(pushStep(A, A, OPEN, null, OPENED)).toEqual({ entry: false, newPass: false });
    // A root already shown gets no second entry either.
    expect(pushStep({ name: "stream" }, { name: "stream" }, null, null, FIRST)).toEqual({ entry: false, newPass: false });
  });

  // The dead row: the path is A's while the item's screen shows B, as in the
  // drawing before the entry has followed the pass, and John clicks A's row
  // in the list beside it. (Once the entry has followed, the path is B's,
  // and A's row is a new entry: aRowOfAnItemBehindThePassIsANewEntry.)
  it("aPushToThePathShownStartsANewPassWhereThePassHasMovedOn", () => {
    expect(pushStep(A, A, OPEN, { tag: B.tag }, OPENED)).toEqual({ entry: false, newPass: true });
    // The pass has ended: no item is in front, and the row opens its item again.
    expect(pushStep(A, A, OPEN, { tag: null }, OPENED)).toEqual({ entry: false, newPass: true });
  });

  // Open pane from the menu of the row the route names: a screen pushed over the item is an entry at the same path.
  it("aScreenPushedOverTheItemShownIsAnEntryAtTheSamePath", () => {
    for (const entry of [OPENED, FIRST]) {
      expect(pushStep(A, A, PANE, { tag: A.tag }, entry)).toEqual({ entry: true, newPass: false });
      expect(pushStep(A, A, PANE, { tag: B.tag }, entry)).toEqual({ entry: true, newPass: true });
      expect(pushStep(A, A, SESSION, { tag: A.tag }, entry)).toEqual({ entry: true, newPass: false });
      // A view that is none of the client's two words is no screen pushed over the item.
      expect(pushStep(A, A, { v: 1, item_id: "qna:2b3b5c56de32", view: "chat" }, { tag: A.tag }, entry)).toEqual({ entry: false, newPass: false });
    }
  });

  // The second review of slice I: the pane of item A is in front, pushed over
  // A, and Open pane is chosen again from A's row menu in the list beside
  // it. The screen asked for is the one in front: no second entry, or Back
  // would have to be pressed twice. It is the very screen only where the
  // entry in front names the same view of the same item and the same
  // session; any other screen pushed over this one is an entry as before.
  it("aScreenPushedOverTheItemThatIsAlreadyInFrontIsNoSecondEntry", () => {
    const PANED = cleanHistoryState(PANE), SESSIONED = cleanHistoryState(SESSION);
    expect(pushStep(A, A, PANE, { tag: A.tag }, PANED)).toEqual({ entry: false, newPass: false });
    expect(pushStep(A, A, SESSION, { tag: A.tag }, SESSIONED)).toEqual({ entry: false, newPass: false });
    // What is handed in is compared as it would be kept: a word beside the identifiers makes no other screen of it.
    expect(pushStep(A, A, { ...PANE, ask: "Shall I?" }, { tag: A.tag }, PANED)).toEqual({ entry: false, newPass: false });
    // The session's own screen over its pane, and the pane over the session's screen: another screen, an entry.
    expect(pushStep(A, A, SESSION, { tag: A.tag }, PANED)).toEqual({ entry: true, newPass: false });
    expect(pushStep(A, A, PANE, { tag: A.tag }, SESSIONED)).toEqual({ entry: true, newPass: false });
    // The entry in front is the same item's and the same session's under another view: the pane is not in front, and is an entry.
    expect(pushStep(A, A, PANE, { tag: A.tag }, cleanHistoryState({ ...PANE, view: "session" }))).toEqual({ entry: true, newPass: false });
    // The pane of another item of the pass, or of another session, is in front: the pane asked for is not it.
    const OTHER_ITEM = cleanHistoryState({ ...PANE, item_id: "qna:9f3c0d1e2a4b" }), OTHER_SESSION = cleanHistoryState({ ...PANE, session_id: "c3d4e5f6-1794010000" });
    expect([OTHER_ITEM.item_id, OTHER_SESSION.session_id]).toEqual(["qna:9f3c0d1e2a4b", "c3d4e5f6-1794010000"]);
    expect(pushStep(A, A, PANE, { tag: B.tag }, OTHER_ITEM)).toEqual({ entry: true, newPass: true });
    expect(pushStep(A, A, PANE, { tag: A.tag }, OTHER_SESSION)).toEqual({ entry: true, newPass: false });
  });

  // The other half of the W2 review's N1, which the parity pass's case 29
  // found end to end. From 700 the list stands beside the detail, and the
  // row of the item that lies under its own pane, or under a session's
  // detail, a steward's or a topic, is a row John can press. Its open asks
  // for the item's own screen at the path already shown, with a state that
  // names no screen: a push of it writes no entry (pushStep), so the row was
  // dead, and the side screen stayed in front. There the open is the way
  // back, as a panel's title over its own item is since X10 of W4's fix wave
  // (openPanelItem of core/side/screens.ts): while the item's screen under
  // the side screen has that very item in front, or has not said yet. Every
  // other open from the list is the push it was, by the step pushStep makes
  // of it.
  it("anOpenFromTheListOfTheItemUnderAScreenPushedOverItIsTheWayBack", () => {
    const covering = [PANE, SESSION, { v: 1, steward: "nix-steward" }, { v: 1, topic: "nix-config" }].map((state) => cleanHistoryState(state));
    for (const entry of covering) {
      const said = JSON.stringify(entry);
      expect(listStep(A, A, OPEN, { tag: A.tag }, entry), said).toBe("back");
      expect(listStep(A, A, OPEN, null, entry), said).toBe("back");
      // A word beside the item's id makes no other open of it.
      expect(listStep(A, A, { ...OPEN, ask: "Shall I?" }, { tag: A.tag }, entry), said).toBe("back");
      // The row of another item, and an item's row while a side screen stands over a root: a push to another path, an entry as any.
      expect(listStep(B, A, OPEN, { tag: B.tag }, entry), said).toEqual({ entry: true, newPass: false });
      expect(listStep({ name: "stream" }, A, OPEN, null, entry), said).toEqual({ entry: true, newPass: false });
      expect(listStep({ name: "fleet" }, A, OPEN, null, entry), said).toEqual({ entry: true, newPass: false });
    }
    // A screen asked for over the item is a push, whatever is in front: Open pane of the row's menu, over the item, over a detail and over the pane itself.
    for (const entry of [OPENED, FIRST, ...covering]) expect(listStep(A, A, PANE, { tag: A.tag }, entry), JSON.stringify(entry)).toEqual(pushStep(A, A, PANE, { tag: A.tag }, entry));
    expect([OPENED, FIRST, ...covering].map((entry) => listStep(A, A, PANE, { tag: A.tag }, entry))).toEqual([{ entry: true, newPass: false }, { entry: true, newPass: false },
      { entry: false, newPass: false }, { entry: true, newPass: false }, { entry: true, newPass: false }, { entry: true, newPass: false }]);
    // With the item itself in front there is nothing to go back from: a push, which writes nothing, and a new pass where the entry has not followed the pass yet.
    for (const entry of [OPENED, FIRST]) {
      expect(listStep(A, A, OPEN, { tag: A.tag }, entry)).toEqual({ entry: false, newPass: false });
      expect(listStep(A, A, OPEN, { tag: B.tag }, entry)).toEqual({ entry: false, newPass: true });
      expect(listStep(A, A, OPEN, { tag: null }, entry)).toEqual({ entry: false, newPass: true });
    }
    // And what a push comes to under a side screen is as it was: no entry, which is why the row was dead.
    for (const entry of covering) expect(pushStep(A, A, OPEN, { tag: A.tag }, entry)).toEqual({ entry: false, newPass: false });
  });

  // The whole-branch review's C12 (the fix wave's Task 54). Where the pass
  // moved on beneath the side screen, or ended there, Back would show
  // another item than the row's, or none, so the open is no way back; and a
  // push of it wrote no entry and began a new pass beneath the side screen,
  // which stayed in front: the row was dead on its first press still, as
  // where an Undo pressed on the item's screen was answered by hera only
  // once a pane had been pushed over the item, and brought the pass beneath
  // it back to the item of the write. There the open writes one entry over
  // the side screen, in the shape of a card's (J64; toldStep): at the same
  // path, with the row's own state, which names no side screen, and on a new
  // pass at the row's item, so that the first press shows the item.
  it("aRowPressedWhereThePassMovedOnBeneathASideScreenIsOneEntryOverIt", () => {
    const covering = [PANE, SESSION, { v: 1, steward: "nix-steward" }, { v: 1, topic: "nix-config" }].map((state) => cleanHistoryState(state));
    for (const entry of covering) {
      const said = JSON.stringify(entry);
      expect(listStep(A, A, OPEN, { tag: B.tag }, entry), said).toEqual({ entry: true, newPass: true });
      expect(listStep(A, A, OPEN, { tag: null }, entry), said).toEqual({ entry: true, newPass: true });
      // A push of it, which the list's open was, writes none: the side screen stayed in front over the new pass.
      expect(pushStep(A, A, OPEN, { tag: B.tag }, entry), said).toEqual({ entry: false, newPass: true });
      expect(pushStep(A, A, OPEN, { tag: null }, entry), said).toEqual({ entry: false, newPass: true });
    }
    // The entry it writes is the row's own open, at the path already shown: it names the item and no side screen, and its way back is the browser's, to the side screen's entry beneath it.
    const { history, calls } = recordedHistory(PANE);
    const step = listStep(A, A, OPEN, { tag: B.tag }, cleanHistoryState(history.state));
    if (step !== "back" && step.entry) pushScreen(history, A, OPEN);
    expect(calls).toEqual([["push", OPEN, "", "/item/4eb450bb3e22b520"]]);
    expect([pushedOver(OPENED), wayBack(OPENED)]).toEqual([false, "back"]);
    // And the pass is a new one at the row's item, whatever pass the item's screen beneath the side screen was on.
    expect(passAt({ tag: A.tag, count: 3 }, A, A, true)).toEqual({ tag: A.tag, count: 4 });
  });

  // The fleet plan's pre-flight, ruling E11: a steward's detail and a topic
  // are screens pushed over another too, each named by its identifier alone,
  // with no word of the client's beside it. A state is one of a pushed screen
  // where it names a view, a steward or a topic; an item's id, a session's
  // with no word for its screen, where a chat was opened from and a screen's
  // own number are none.
  it("aStateOfAScreenPushedOverAnotherNamesAViewAStewardOrATopic", () => {
    for (const state of [{ v: 1, view: "pane" }, { v: 1, session_id: "48d63b54-1793914207", view: "session" }, { v: 1, steward: "nix-steward" }, { v: 1, topic: "nix-config" },
      { v: 1, item_id: "qna:2b3b5c56de32", steward: "nix-steward" }] as const) expect(pushedOver(state), JSON.stringify(state)).toBe(true);
    for (const state of [{ v: 1 }, { v: 1, item_id: "qna:2b3b5c56de32" }, { v: 1, session_id: "48d63b54-1793914207" }, { v: 1, scroll: 120 },
      { v: 1, item_id: "chat:e6f7a8b9-1794060000", from: "item" }] as const) expect(pushedOver(state), JSON.stringify(state)).toBe(false);
  });

  // A row of the Fleet's list opens its screen at the Fleet's own path, and a
  // steward's question leads to its steward from the item's: each is an entry
  // at the path shown, as the pane is, and the same row opened twice is one.
  it("aStewardsDetailAndATopicPushedAtThePathShownAreEntriesAndTheScreenInFrontIsNoSecond", () => {
    const FLEET = { name: "fleet" } as const;
    const NIX = { v: 1, steward: "nix-steward" }, QUIET = { v: 1, steward: "quiet-steward" }, TOPIC = { v: 1, topic: "nix-config" }, OTHER_TOPIC = { v: 1, topic: "fleet" };
    for (const state of [NIX, TOPIC, SESSION, { v: 1, session_id: "48d63b54-1793914207", view: "pane" }]) {
      expect(pushStep(FLEET, FLEET, state, null, FIRST), JSON.stringify(state)).toEqual({ entry: true, newPass: false });
      expect(pushStep(FLEET, FLEET, state, null, cleanHistoryState(state)), JSON.stringify(state)).toEqual({ entry: false, newPass: false });
      expect(pushStep(FLEET, FLEET, { ...state, ask: "Shall I?" }, null, cleanHistoryState(state)), JSON.stringify(state)).toEqual({ entry: false, newPass: false });
    }
    // Another steward's detail, another topic, and one kind of screen over another: each another screen, an entry.
    expect(pushStep(FLEET, FLEET, NIX, null, cleanHistoryState(QUIET))).toEqual({ entry: true, newPass: false });
    expect(pushStep(FLEET, FLEET, TOPIC, null, cleanHistoryState(OTHER_TOPIC))).toEqual({ entry: true, newPass: false });
    expect(pushStep(FLEET, FLEET, NIX, null, cleanHistoryState(TOPIC))).toEqual({ entry: true, newPass: false });
    expect(pushStep(FLEET, FLEET, TOPIC, null, cleanHistoryState(NIX))).toEqual({ entry: true, newPass: false });
    expect(pushStep(FLEET, FLEET, SESSION, null, cleanHistoryState(NIX))).toEqual({ entry: true, newPass: false });
    expect(pushStep(FLEET, FLEET, NIX, null, cleanHistoryState(SESSION))).toEqual({ entry: true, newPass: false });
    // The bare Fleet asked for under a screen pushed over it is no entry: the way there is Back.
    expect(pushStep(FLEET, FLEET, { v: 1 }, null, cleanHistoryState(NIX))).toEqual({ entry: false, newPass: false });
    expect(pushStep(FLEET, FLEET, null, null, cleanHistoryState(TOPIC))).toEqual({ entry: false, newPass: false });
    // Over an item's screen, as the header of a steward's question pushes it; the pass is judged as before.
    expect(pushStep(A, A, NIX, { tag: A.tag }, OPENED)).toEqual({ entry: true, newPass: false });
    expect(pushStep(A, A, NIX, { tag: B.tag }, OPENED)).toEqual({ entry: true, newPass: true });
    expect(pushStep(A, A, NIX, { tag: A.tag }, cleanHistoryState(NIX))).toEqual({ entry: false, newPass: false });
    expect(pushStep(A, A, TOPIC, { tag: A.tag }, cleanHistoryState(NIX))).toEqual({ entry: true, newPass: false });
  });
});

// W7's Task 19 (the plan's decision 7; John's J56): the history's entry
// follows the pass. As J, K or Next moves the pass to another item, the
// entry in front is replaced with that item's path and id, and no entry is
// written: a reload then shows the item John was on, and a chat pushed from
// that item has that item's entry beneath it. Only the item's own entry
// follows; one of a screen pushed over the item is that screen's, and the
// item's entry beneath it follows once it is in front again.
describe("the entry follows the pass", () => {
  const A = { tag: "4eb450bb3e22b520", itemId: "qna:2b3b5c56de32" }, B = { tag: "2805c8d5d9dfcc11", itemId: "qna:9f3c0d1e2a4b" };
  const AT_A: Route = { name: "item", tag: A.tag }, AT_B: Route = { name: "item", tag: B.tag };
  const OPENED = cleanHistoryState({ v: 1, item_id: A.itemId }), FIRST = cleanHistoryState(null);
  const PANED = cleanHistoryState({ v: 1, item_id: A.itemId, session_id: "48d63b54-1793914207", view: "pane" });

  it("aMoveOfThePassReplacesTheEntrysItemAndWritesNoEntry", () => {
    const step = passStep(OPENED, B);
    expect(step).toStrictEqual({ path: "/item/2805c8d5d9dfcc11", state: { v: 1, item_id: "qna:9f3c0d1e2a4b" } });
    // App hands the step to the one writer that replaces an entry: one replace, and no push.
    const { history, calls } = recordedHistory({ v: 1, item_id: A.itemId, ask: "Shall I?" });
    replaceWithPath(history, step.path, step.state);
    expect(calls).toStrictEqual([["replace", { v: 1, item_id: "qna:9f3c0d1e2a4b" }, "", "/item/2805c8d5d9dfcc11"]]);
    // The state's other members are kept: where a chat was opened from, and a screen's own number.
    expect(passStep({ v: 1, item_id: "chat:e6f7a8b9-1794060000", from: "item", scroll: 120 }, B).state).toStrictEqual({ v: 1, item_id: B.itemId, from: "item", scroll: 120 });
    // The page's first entry, an item opened by its link, names no item and gains none: its way back stays the stream, and a pushed entry's stays Back.
    const first = passStep(FIRST, B);
    expect(first).toStrictEqual({ path: "/item/2805c8d5d9dfcc11", state: { v: 1 } });
    expect([wayBack(first.state), wayBack(step.state)]).toEqual(["stream", "back"]);
    // The entry handed in is left as it was.
    expect([OPENED, FIRST]).toStrictEqual([{ v: 1, item_id: A.itemId }, { v: 1 }]);
    // What is written is what a state may keep, whatever was handed in: a word is dropped where the entry is replaced.
    replaceWithPath(history, step.path, { ...step.state, ask: "Shall I?" } as HistoryState);
    expect(calls.at(-1)).toStrictEqual(["replace", { v: 1, item_id: B.itemId }, "", "/item/2805c8d5d9dfcc11"]);
    // A tag out of form makes no path, and so no step (P9).
    expect(() => passStep(OPENED, { tag: "Retry the shard", itemId: B.itemId })).toThrow("a tag out of form");
    // With no state handed in the writer keeps the entry's own, as before.
    replaceWithPath(history, "/stream");
    expect(calls.at(-1)).toStrictEqual(["replace", { v: 1, item_id: A.itemId }, "", "/stream"]);
  });

  it("aReloadShowsTheItemThePassHadMovedTo", () => {
    const step = passStep(OPENED, B);
    // The path a reload loads is that item's route, and the state it reads back is the one written.
    expect(parseRoute(step.path)).toEqual(AT_B);
    const { history, calls } = recordedHistory(OPENED);
    replaceWithPath(history, step.path, step.state);
    const kept: unknown = JSON.parse(JSON.stringify(calls[0]?.[1]));
    expect(cleanHistoryState(kept)).toStrictEqual({ v: 1, item_id: B.itemId });
    expect(calls[0]?.[3]).toBe(routePath(AT_B));
    // The page that loads there begins its pass at that item, and owes its entry nothing while it shows it.
    expect(passAt({ tag: null, count: 0 }, AT_B, AT_B, false)).toEqual({ tag: B.tag, count: 1 });
    expect(passOwed(AT_B, cleanHistoryState(kept), { id: B.itemId, tag: B.tag })).toBeNull();
  });

  it("aRowOfAnItemBehindThePassIsANewEntry", () => {
    // John opened A, and the pass moved on to B: the entry is owed B, and takes it.
    const owed = passOwed(AT_A, OPENED, { id: B.itemId, tag: B.tag });
    expect(owed).toEqual(B);
    const step = passStep(OPENED, B);
    const shown = parseRoute(step.path);
    expect(shown).toEqual(AT_B);
    if (shown === null) throw new Error("the step's path is a route");
    // A's row, clicked in the list beside the item: another path now, so a new entry, and its screen makes its own pass.
    expect(pushStep(shown, AT_A, { v: 1, item_id: A.itemId }, { tag: B.tag }, step.state)).toEqual({ entry: true, newPass: false });
    // B's own row, the item in front: nothing.
    expect(pushStep(shown, AT_B, { v: 1, item_id: B.itemId }, { tag: B.tag }, step.state)).toEqual({ entry: false, newPass: false });
    // Once the pass has ended on B, B's row opens it again on a new pass, with no entry, as before.
    expect(pushStep(shown, AT_B, { v: 1, item_id: B.itemId }, { tag: null }, step.state)).toEqual({ entry: false, newPass: true });
  });

  it("theEntryIsOwedTheItemInFrontOnlyWhileItIsTheItemsOwn", () => {
    // The item's own entry, a row's open or the page's first: owed the item the pass shows, where that is another than the path's.
    for (const entry of [OPENED, FIRST]) {
      expect(passOwed(AT_A, entry, { id: B.itemId, tag: B.tag })).toEqual(B);
      expect(passOwed(AT_A, entry, { id: A.itemId, tag: A.tag })).toBeNull();
      // The item's screen has not said what it shows; the pass has ended; the item in front has no tag the page knows.
      expect([passOwed(AT_A, entry, null), passOwed(AT_A, entry, { id: null, tag: null }), passOwed(AT_A, entry, { id: B.itemId, tag: null })]).toEqual([null, null, null]);
    }
    // A screen pushed over the item is in front: the entry is that screen's, and names the item it was pushed over.
    for (const entry of [PANED, cleanHistoryState({ v: 1, session_id: "48d63b54-1793914207", view: "session" }), cleanHistoryState({ v: 1, steward: "nix-steward" }),
      cleanHistoryState({ v: 1, topic: "nix-config" })]) expect(passOwed(AT_A, entry, { id: B.itemId, tag: B.tag }), JSON.stringify(entry)).toBeNull();
    // Once that screen has gone the item's own entry is in front again, and is owed the item the pass came to beneath it.
    expect(passOwed(AT_A, OPENED, { id: B.itemId, tag: B.tag })).toEqual(B);
    // On every other route no entry follows anything, whatever a screen that is going said last.
    for (const name of ["stream", "history", "fleet", "health", "settings", "pair"] as const) expect(passOwed({ name }, OPENED, { id: B.itemId, tag: B.tag }), name).toBeNull();
  });

  // The pass the item's screen walks is the root's to keep, now that the
  // route's tag moves with it: the tag the pass began at and a count, on
  // which that screen makes its model anew. The pass's own move changes
  // neither; every other change of the route's item begins a new pass.
  it("aNewPassBeginsWhereTheRouteChangesByAnythingButThePassesOwnMove", () => {
    const NONE: PassAt = { tag: null, count: 0 };
    // A row's open, from the stream: a pass at A.
    const atA = passAt(NONE, { name: "stream" }, AT_A, false);
    expect(atA).toEqual({ tag: A.tag, count: 1 });
    // The pass moved to B and the entry followed: the root asks nothing of passAt, and the pass is as it was.
    // A screen pushed over the item, and Back from it, at the path shown: the same pass, and the very record.
    expect(passAt(atA, AT_B, AT_B, false)).toBe(atA);
    // A's row beside it, a new entry: a new pass at A, though the pass before began there too.
    const again = passAt(atA, AT_B, AT_A, false);
    expect(again).toEqual({ tag: A.tag, count: 2 });
    // Back from that entry to B's: a new pass at B.
    expect(passAt(again, AT_A, AT_B, false)).toEqual({ tag: B.tag, count: 3 });
    // The row of the path's own item, opened where the pass has ended or has moved on from it (pushStep's newPass): a new pass at it.
    expect(passAt(atA, AT_A, AT_A, true)).toEqual({ tag: A.tag, count: 2 });
    expect(passAt(atA, AT_B, AT_B, true)).toEqual({ tag: B.tag, count: 2 });
    // A root: no pass, and the count is kept, so that the next pass at the same item is another.
    for (const name of ["stream", "history", "fleet", "health", "settings", "pair"] as const) expect(passAt(atA, AT_A, { name }, false), name).toEqual({ tag: null, count: 1 });
    expect(passAt({ tag: null, count: 1 }, { name: "stream" }, AT_A, false)).toEqual({ tag: A.tag, count: 2 });
  });
});

// The screens' review, N11 (ruling Q22): the way back from an item's screen.
// An entry the page pushed has the list's entry, or the item's, under it, and
// the browser's own Back is the way. An item opened by its link, a second
// tab's, a pasted address or a notification's (D14), is the page's first
// entry: nothing of the page lies before it, so the way back is the stream,
// put in that entry's place. The page tells the two apart by what the entry's
// state holds: every push of a screen on an item's route writes the id of its
// item or the word of the screen pushed over it, and an entry the browser
// made by loading the address holds neither.
describe("the way back from an item's screen", () => {
  it("anEntryThePagePushedGoesBackAndThePagesFirstGoesToTheStream", () => {
    const { history, calls } = recordedHistory(null);
    const item = { name: "item", tag: "4eb450bb3e22b520" } as const;
    // What each push of a screen on an item's route writes, read back as the root reads an entry's state.
    pushScreen(history, item, { v: 1, item_id: "qna:2b3b5c56de32" });                                               // a row's open, and a chat's
    pushScreen(history, item, { v: 1, item_id: "qna:2b3b5c56de32", session_id: "48d63b54-1793914207", view: "pane" });   // the pane, pushed over the item
    pushScreen(history, item, { v: 1, session_id: "48d63b54-1793914207", view: "session" });                         // the session that asks
    expect(calls.map((call) => wayBack(cleanHistoryState(call[1])))).toEqual(["back", "back", "back"]);
    // An address loaded: no state, or the state that holds nothing which the load's own replace leaves.
    expect([wayBack(cleanHistoryState(null)), wayBack(cleanHistoryState(undefined)), wayBack({ v: 1 })]).toEqual(["stream", "stream", "stream"]);
    replaceWithPath(history, "/item/4eb450bb3e22b520#x");
    expect(wayBack(cleanHistoryState(calls.at(-1)![1]))).toBe("stream");
    // A number of a screen's own, and an identifier no push writes alone, are no sign of a push.
    expect([wayBack({ v: 1, scroll: 120 }), wayBack({ v: 1, session_id: "48d63b54-1793914207" })]).toEqual(["stream", "stream"]);
  });

  // The fleet plan's pre-flight, ruling E11: a steward's detail and a topic
  // are pushed with the steward's name or the topic's alone, so each of those
  // is the sign of a push as the word of a screen is, and the way back from
  // one is the browser's own Back, to the Fleet's list or the item under it.
  it("aStewardsDetailAndATopicGoBackAsEveryScreenPushedOverAnotherDoes", () => {
    const { history, calls } = recordedHistory(null);
    pushScreen(history, { name: "fleet" }, { v: 1, steward: "nix-steward" });
    pushScreen(history, { name: "fleet" }, { v: 1, topic: "nix-config" });
    pushScreen(history, { name: "fleet" }, { v: 1, session_id: "48d63b54-1793914207", view: "session" });
    pushScreen(history, { name: "item", tag: "4eb450bb3e22b520" }, { v: 1, steward: "nix-steward" });
    expect(calls.map((call) => wayBack(cleanHistoryState(call[1])))).toEqual(["back", "back", "back", "back"]);
    expect([wayBack({ v: 1, steward: "nix-steward" }), wayBack({ v: 1, topic: "nix" })]).toEqual(["back", "back"]);
  });
});

// A pairing that completes shows the inbox (the parity pass's Task 60; the
// design, 5.2). hera's link opens the page at `/pair`, which is no root's and
// draws no list: a page that stayed there once it was paired stood under the
// navigation with its list empty, until John pressed Inbox. So at the moment
// a pairing completes on that route the entry in place becomes the stream's.
// It is replaced and none is written: Back finds no entry of a link that is
// spent, and the browser's history is no longer by one.
//
// The browser here is its entries alone, each a URL and a state, and the
// place of the one in front: what a push and a replace do to them is the
// browser's own rule.
function browserAt(url: string): { history: HistoryPort; entries: { url: string; state: unknown }[]; pushes: () => number } {
  const entries: { url: string; state: unknown }[] = [{ url: "/", state: null }, { url, state: null }];
  let at = entries.length - 1, pushed = 0;
  const history: HistoryPort = {
    get state() {
      return entries[at]!.state;
    },
    pushState: (state, _unused, to) => {
      entries.splice(at + 1, entries.length, { url: to, state });
      at += 1;
      pushed += 1;
    },
    replaceState: (state, _unused, to) => {
      entries[at] = { url: to, state };
    },
  };
  return { history, entries, pushes: () => pushed };
}

describe("a pairing that completes shows the stream", () => {
  it("aPairingThatCompletesOnThePairRoutePutsTheStreamInItsEntry", () => {
    // The page was opened by hera's link, over the entry of a page before it: the code is in the fragment.
    const browser = browserAt("/pair#day6-mTEWr8OgGabwfPAjg");
    // The page's start reads the code and takes the fragment from the URL (5.2 step 3; main.tsx).
    replaceWithPath(browser.history, "/pair#day6-mTEWr8OgGabwfPAjg");
    expect(browser.entries).toStrictEqual([{ url: "/", state: null }, { url: "/pair", state: { v: 1 } }]);
    // The pairing completes while the route is the pairing's: the page stands at the stream from now on.
    expect(replaceWhenPaired(browser.history, { name: "pair" })).toStrictEqual({ name: "stream" });
    // By a replace: the history is as long as it was, the entry that was the pairing's is the stream's, and the entry before it is as it was.
    expect(browser.entries).toHaveLength(2);
    expect(browser.pushes()).toBe(0);
    expect(browser.entries).toStrictEqual([{ url: "/", state: null }, { url: "/stream", state: { v: 1 } }]);
    // And no entry holds a fragment, or the code in any part of it.
    for (const entry of browser.entries) {
      expect(entry.url).not.toContain("#");
      expect(JSON.stringify(entry)).not.toContain("day6-mTEWr8OgGabwfPAjg");
    }
  });

  // The stream's entry is a root's own, as the navigation's entry writes it
  // (pushRoute): whatever the pairing's entry held, it names no item and no
  // screen pushed over the stream, and holds no number of another screen.
  it("theStreamsEntryHoldsNothingOfThePairingsEntry", () => {
    const { history, calls } = recordedHistory({ v: 1, item_id: "qna:2b3b5c56de32", session_id: "48d63b54-1793914207", view: "pane", steward: "nix-steward", topic: "nix-config", from: "item",
      scroll: 120, ask: "Shall I?" });
    expect(replaceWhenPaired(history, { name: "pair" })).toStrictEqual({ name: "stream" });
    expect(calls).toStrictEqual([["replace", { v: 1 }, "", "/stream"]]);
    expect(wayBack(cleanHistoryState(calls[0]![1]))).toBe("stream");
    expect(pushedOver(cleanHistoryState(calls[0]![1]))).toBe(false);
  });

  // The rule is the pairing route's alone. A pairing that completes on any
  // other route leaves the page where it stands, with nothing written: a link
  // pasted into the unpaired screen's field at the stream's path or a root's,
  // and one pasted over Health, where a rewound audit's alarm asked for the
  // pairing (J51), each of which draws its own screen once the page is paired.
  it("aPairingThatCompletesOnAnyOtherRouteWritesNothing", () => {
    const { history, calls } = recordedHistory({ v: 1, scroll: 120 });
    const others: Route[] = [{ name: "stream" }, { name: "history" }, { name: "fleet" }, { name: "health" }, { name: "settings" }, { name: "item", tag: "4eb450bb3e22b520" }];
    for (const shown of others) expect(replaceWhenPaired(history, shown), shown.name).toBeNull();
    expect(calls).toStrictEqual([]);
  });
});

// Web push (the design, 10.2; W5's Review Focus 4): the worker tells an open
// page which path a card's click is for, as `{ t: "open", path }`, after its
// own check of the path. The page checks again what it is told, by its own
// rule, and opens the stream or an item and nothing else.
describe("a path the worker tells the page (10.2)", () => {
  it("thePageOpensOnlyAPathOfTheTwoFormsItIsTold", () => {       // Review Focus 4: the page checks again what the worker checked
    expect(routeToldByWorker({ t: "open", path: "/stream" })).toEqual({ name: "stream" });
    expect(routeToldByWorker({ t: "open", path: "/item/0123456789abcdef" })).toEqual({ name: "item", tag: "0123456789abcdef" });
    for (const data of [{ t: "open", path: "/settings" }, { t: "open", path: "/pair" }, { t: "open", path: "/" }, { t: "open", path: 7 }, { t: "open", path: "https://evil.example/" }, { t: "open", path: "//evil.example/x" },
      { t: "open", path: "/item/0123456789abcdef?x" }, { t: "open" }, { t: "go", path: "/stream" }, { path: "/stream" }, "/stream", null, 3, ["/stream"]])
      expect(routeToldByWorker(data), JSON.stringify(data)).toBeNull();
  });

  it("everyOtherRootAndEveryPathOutOfFormIsNoRouteToOpen", () => {
    // Each root but the stream is a route of the page, and none of them is opened for a worker.
    for (const name of ["history", "fleet", "health", "settings", "pair"]) expect(routeToldByWorker({ t: "open", path: "/" + name }), name).toBeNull();
    // A tag out of form, a path with something after it, and an address that only ends in one of the two forms.
    for (const path of ["/item/0123456789ABCDEF", "/item/0123456789abcde", "/item/0123456789abcdef/", "/item/", "/stream/", "/stream#x", "/stream?x", " /stream", "/stream\n", "stream",
      "https://inbox.vulcan.lan/stream", "//inbox.vulcan.lan/item/0123456789abcdef", "javascript:alert(1)", ""])
      expect(routeToldByWorker({ t: "open", path }), JSON.stringify(path)).toBeNull();
    // The two keys are read from the message's own, and each alone: a word that only looks like the one, and what is inherited, are none.
    for (const data of [{ t: "OPEN", path: "/stream" }, { t: ["open"], path: "/stream" }, { t: "open", path: ["/stream"] }, { t: "open", path: { name: "stream" } }, { t: "open", path: null },
      Object.create({ t: "open", path: "/stream" }) as unknown, Object.assign(Object.create({ path: "/stream" }) as object, { t: "open" }), undefined, true, () => "/stream"])
      expect(routeToldByWorker(data), JSON.stringify(data)).toBeNull();
    // What else the message holds changes nothing of what its path is.
    expect(routeToldByWorker({ t: "open", path: "/stream", to: "https://evil.example/" })).toEqual({ name: "stream" });
  });

  // John's decision J64 of 2026-11-24, on the launch ruling's F2 (the parity
  // plan's Q22): a card pressed for the item, or for the stream, that stands
  // under a side screen, a pane, a session's detail, a steward's or a topic,
  // brings it to the front, by one new entry over that screen's whose state
  // holds nothing. Before it the root pushed what the worker told as any
  // push of a state that holds nothing, and such a push to the path already
  // shown writes no entry, so the card left the side screen in front. The
  // rule is the card's alone (toldStep): pushStep is as it was.
  const tag = "0123456789abcdef", other = "4eb450bb3e22b520";
  // The two routes are the ones the page makes of what the worker tells it.
  const item = routeToldByWorker({ t: "open", path: "/item/" + tag }), stream = routeToldByWorker({ t: "open", path: "/stream" });
  if (item === null || stream === null) throw new Error("the two forms are routes");
  const FIRST = cleanHistoryState(null), OPENED = cleanHistoryState({ v: 1, item_id: "qna:2b3b5c56de32" });
  const PANED = cleanHistoryState({ v: 1, item_id: "qna:2b3b5c56de32", session_id: "48d63b54-1793914207", view: "pane" });
  const DETAILED = cleanHistoryState({ v: 1, session_id: "48d63b54-1793914207", view: "session" }), STEWARD = cleanHistoryState({ v: 1, steward: "nix-steward" });
  const TOPIC = cleanHistoryState({ v: 1, topic: "nix-config" });

  it("aCardPressedForWhatStandsUnderASideScreenIsAnEntryOverIt", () => {
    expect([PANED, DETAILED, STEWARD, TOPIC].map(pushedOver)).toEqual([true, true, true, true]);
    for (const entry of [PANED, DETAILED, STEWARD, TOPIC]) {
      expect(toldStep(item, item, { tag }, entry)).toEqual({ entry: true, newPass: false });
      expect(toldStep(stream, stream, null, entry)).toEqual({ entry: true, newPass: false });
      // The pass had moved on beneath the side screen, or ended: the card's item is shown anew.
      expect(toldStep(item, item, { tag: other }, entry)).toEqual({ entry: true, newPass: true });
      expect(toldStep(item, item, { tag: null }, entry)).toEqual({ entry: true, newPass: true });
      // The rule is the card's alone: any other push of a state that holds nothing at the path shown still writes nothing.
      expect(pushStep(item, item, { v: 1 }, { tag }, entry)).toEqual({ entry: false, newPass: false });
      expect(pushStep(stream, stream, { v: 1 }, null, entry)).toEqual({ entry: false, newPass: false });
    }
  });

  // The entry the root writes for a card: at the card's path, with a state
  // that holds nothing, so that it names no side screen, which is then drawn
  // no longer, and the item's own Back leads to the stream, as from any link.
  it("theEntryACardWritesNamesNoSideScreenAndLeadsBackToTheStream", () => {
    const { history, calls } = recordedHistory(PANED);
    pushScreen(history, item, { v: 1 });
    expect(calls).toEqual([["push", { v: 1 }, "", "/item/0123456789abcdef"]]);
    expect(pushedOver(cleanHistoryState({ v: 1 }))).toBe(false);
    expect(wayBack(cleanHistoryState({ v: 1 }))).toBe("stream");
  });

  it("aCardPressedForWhatIsAlreadyInFrontWritesNothing", () => {
    for (const entry of [FIRST, OPENED]) {
      expect(toldStep(item, item, { tag }, entry)).toEqual({ entry: false, newPass: false });
      expect(toldStep(item, item, null, entry)).toEqual({ entry: false, newPass: false });
      expect(toldStep(stream, stream, null, entry)).toEqual({ entry: false, newPass: false });
      // The item's screen shows another item of its pass in the drawing before the entry has followed: no entry, and the card's item anew, as pushStep has it.
      expect(toldStep(item, item, { tag: other }, entry)).toEqual({ entry: false, newPass: true });
    }
  });

  it("aCardPressedFromAnywhereElseIsAnEntryWhateverStandsThere", () => {
    for (const entry of [FIRST, PANED, DETAILED, STEWARD]) {
      expect(toldStep({ name: "item", tag: other }, item, { tag: other }, entry)).toEqual({ entry: true, newPass: false });
      expect(toldStep({ name: "fleet" }, stream, null, entry)).toEqual({ entry: true, newPass: false });
      expect(toldStep(item, stream, { tag }, entry)).toEqual({ entry: true, newPass: false });
    }
  });
});

describe("the title", () => {
  // The whole-branch review's C11 (the fix wave's Task 54; the coordinator's
  // ruling of 2026-11-24 on Task 16). Whether the item on screen is a
  // Positron item is what the item's screen has said of the pass in front;
  // and until it has said, what the stream's rows say of the item the path
  // names. What a screen said under an earlier pass is of an item that is in
  // front no more (saidUnder of ui/keys.ts gives null for it, held by
  // keys.test.ts), and is not read as a word of the item in front: a
  // Positron item opened over a personal one is titled `Positron item` in
  // the drawing that opens it, and no count shows for that drawing. What
  // that screen stands at is handed in beside it, and is the next test's.
  it("thePositronJudgementOfTheTitleIsOfThePassInFrontAndElseOfTheRows", () => {
    const P: Route = { name: "item", tag: "0123456789abcdef" }, X: Route = { name: "item", tag: "fedcba9876543210" };
    const rows = [{ tag: X.tag, positron: false }, { tag: P.tag, positron: true }];
    // The drawing that opens the Positron item: its screen has said nothing of this pass, and the rows say what it is.
    expect(positronInFront(P, null, rows, null)).toBe(true);
    expect(positronInFront(X, null, rows, null)).toBe(false);
    // An item the rows do not hold, as one opened by its link before the stream has it: no Positron item is known.
    expect(positronInFront(P, null, [], null)).toBe(false);
    expect(positronInFront(P, null, [{ tag: X.tag, positron: true }], null)).toBe(false);
    // Once the item's screen has said what its pass shows, that is the judgement, whatever the rows say of the path's item: the pass moves on from it, to a
    // Positron item and from one, and the entry's path follows a drawing later.
    expect(positronInFront(X, { positron: true }, rows, { positron: true })).toBe(true);
    expect(positronInFront(P, { positron: false }, rows, { positron: false })).toBe(false);
    expect(positronInFront(P, { positron: true }, [], { positron: true })).toBe(true);
    // On every other route no item is on screen, whatever a screen that is going said last.
    for (const name of ["stream", "history", "fleet", "health", "settings", "pair"] as const) expect(positronInFront({ name }, { positron: true }, rows, { positron: true }), name).toBe(false);
    // So the title of the drawing that opens the Positron item reads `Positron item`, where `Inbox` was read while the personal item was in front; the
    // count stands before both (J224; until then it came last, and the Positron item's title had none).
    expect([pageTitle(5, positronInFront(X, { positron: false }, rows, { positron: false })), pageTitle(5, positronInFront(P, null, rows, null))]).toEqual(["(5) Inbox", "(5) Positron item"]);
  });

  // The fix wave's Task 54, its second fix round (P9; C11.7's title rule). The item's screen is one screen through every pass, and it lets go of the item
  // of the pass before only after the drawing that begins the next has been painted: for that drawing it shows the earlier item still. Where that item is a
  // Positron item and the next a personal one, opened from its row, by a card or by the browser's Back, the rows said that a personal item was in front, and
  // the title read `Inbox (n)` beside the Positron item's screen. So the judgement is handed what that screen last said it shows, whatever pass it said it
  // under (`stands`), and holds while that is a Positron item: the screen says what it shows as each drawing of its own is committed, so the word is of the
  // screen John sees, and it is null or another item's in the very drawing that lets the Positron item go.
  it("theTitleHoldsWhileTheScreenOfAnEarlierPassStillShowsAPositronItem", () => {
    const P: Route = { name: "item", tag: "0123456789abcdef" }, X: Route = { name: "item", tag: "fedcba9876543210" };
    const rows = [{ tag: X.tag, positron: false }, { tag: P.tag, positron: true }];
    // The drawing that begins a new pass at the personal item X while the screen shows the Positron item P: nothing is said of this pass, the rows say X
    // is personal, and the screen stands at P.
    expect(positronInFront(X, null, rows, { positron: true })).toBe(true);
    expect(pageTitle(5, positronInFront(X, null, rows, { positron: true }))).toBe("(5) Positron item");
    // The same of an item the rows do not hold, as one opened by its link.
    expect(positronInFront(X, null, [], { positron: true })).toBe(true);
    // The screen has let P go, and says that it shows nothing: the rows answer for X, and the title is the Inbox's.
    expect(positronInFront(X, null, rows, null)).toBe(false);
    expect(pageTitle(5, positronInFront(X, null, rows, null))).toBe("(5) Inbox");
    // The other way is as it was: a personal item on the screen of the pass before holds nothing, and the rows say that P, just opened, is a Positron item.
    expect(positronInFront(P, null, rows, { positron: false })).toBe(true);
    expect(positronInFront(X, null, rows, { positron: false })).toBe(false);
    // On a route that is no item's the item's screen is not drawn, whatever it said last as it went.
    for (const name of ["stream", "history", "fleet", "health", "settings", "pair"] as const) expect(positronInFront({ name }, null, rows, { positron: true }), name).toBe(false);
  });


  // J224 (John, 2026-12-14: "Add inbox count badges to the web app so that I see it in the tab title"): the count comes first, on every route, a Positron
  // item's screen too. Until then it came last, `Inbox (9)`, and `Positron item` carried none.
  it("the title is a count and the client's own words, the count first", () => {
    expect([pageTitle(null, false), pageTitle(9, false), pageTitle(9, true)]).toEqual(["Inbox", "(9) Inbox", "(9) Positron item"]);
    expect([pageTitle(1, false), pageTitle(120, false), pageTitle(120, true)]).toEqual(["(1) Inbox", "(120) Inbox", "(120) Positron item"]);
  });

  it("a Positron item's screen has its title before any count is known, and no parentheses read at 0 or before a count", () => {
    expect([pageTitle(null, true), pageTitle(0, true), pageTitle(0, false), pageTitle(null, false)]).toEqual(["Positron item", "Positron item", "Inbox", "Inbox"]);
  });

  it("the title's words after the count are one of the two fixed lines, whatever the count", () => {
    for (const n of [null, 0, 1, 9, 44]) for (const positron of [false, true]) expect(pageTitle(n, positron)).toMatch(/^(?:\([1-9][0-9]*\) )?(?:Inbox|Positron item)$/);
  });
});

// The layout is what two questions of the window's width answer, and the
// questions are the sheets' own media queries, in em (the Agenda look's
// plan, stage 3; audit 3, row 13): the page asks the browser the same two
// and counts no pixel itself, so that script and sheet change the layout at
// the same width whatever size of type a reader's browser starts from.
describe("the layout", () => {
  it("three layouts by what the two widths answer (section 8)", () => {
    expect([layoutOf(false, false), layoutOf(true, false), layoutOf(true, true)]).toEqual(["one", "two", "three"]);
    // The wider question holds only where the narrower does; were a browser to say otherwise, the wider is believed.
    expect(layoutOf(false, true)).toBe("three");
  });

  // One pane over the list's column and the detail's both (John's word of
  // 2026-12-06: "Neither Read, Fleet, Health nor Settings seem to use it at
  // all, so all of those should be able to use the full area without
  // splitting the screen into two columns."): Read's list always; the Fleet's
  // while no screen stands over it, and its own column again while one does;
  // the detail's pane on Health and on Settings, the router review over
  // Health with it. The Inbox, an item's route and the pairing's keep what
  // they had; and one column has one pane anyway.
  it("oneRootsPaneTakesBothColumnsFrom700WhereItStandsAlone", () => {
    for (const layout of ["two", "three"] as const) {
      expect([fullPane(layout, "history", false), fullPane(layout, "history", true)], layout).toEqual(["list", "list"]);
      expect([fullPane(layout, "fleet", false), fullPane(layout, "fleet", true)], layout).toEqual(["list", null]);
      for (const route of ["health", "settings"] as const) expect([fullPane(layout, route, false), fullPane(layout, route, true)], layout + " " + route).toEqual(["detail", "detail"]);
      for (const route of ["stream", "item", "pair"] as const) expect([fullPane(layout, route, false), fullPane(layout, route, true)], layout + " " + route).toEqual([null, null]);
    }
    for (const route of ["stream", "item", "history", "fleet", "health", "settings", "pair"] as const)
      expect([fullPane("one", route, false), fullPane("one", route, true)], route).toEqual([null, null]);
  });

  it("the two widths are the design's 700 and 1,100 at 16 CSS pixels an em, and are asked in em", () => {
    expect([TWO_FROM_EM * 16, THREE_FROM_EM * 16]).toEqual([700, 1100]);
    expect([TWO_QUERY, THREE_QUERY]).toEqual(["(min-width: 43.75em)", "(min-width: 68.75em)"]);
  });

  // Every width a sheet asks of the window is one of the two, in the words the page asks them in: a sheet that came to ask a third, or one of these in px, would lay the page out at a width the script does not know.
  it("the sheets ask the same two questions and no other width", () => {
    const sheets = listFiles("src/styles").filter((file) => file.endsWith(".css"));
    const asked = new Set(sheets.flatMap((file) => [...readText("src/styles/" + file).matchAll(/@media\s*([^{]*\b(?:width|height)\b[^{]*)\{/g)].map((found) => String(found[1]).trim())));
    expect([...asked].sort()).toEqual([TWO_QUERY, THREE_QUERY]);
    // And the page asks them of the browser, by their names, where it reads its layout.
    const shell = readText("src/ui/App.tsx");
    expect(shell).toContain("const two = window.matchMedia(TWO_QUERY), three = window.matchMedia(THREE_QUERY), room = window.matchMedia(INSPECTOR_QUERY);");
    expect(shell).not.toContain("innerWidth");
  });
});
