// Which of the fleet's screens an entry of the history names (section 8;
// D17, P9): the pane, a session's detail, a steward's or a topic, each by an
// identifier of C0.5 and the client's own word for the screen, and by nothing
// a session or John wrote. Natively these were SwiftUI's navigation path, so
// no Swift test names a case here: each is the plan's own.
//
// A row of the Fleet's list always pushes (the pre-flight's ruling E11), as a
// row of the stream's list does, so nothing here says how a row opens; what a
// push of such a state comes to is `pushStep`'s, held by routes.test.ts.
import { describe, expect, it } from "vitest";
import { cleanHistoryState, pushStep, pushedOver } from "../../../src/core/app/routes";
import type { HistoryState, Route } from "../../../src/core/app/routes";
import type { TagFound } from "../../../src/core/app/session";
import type { HeldChatReturn } from "../../../src/core/item/escapeAction";
import { Cell } from "../../../src/core/observe";
import { keyTargetOf } from "../../../src/core/side/detailScreens";
import type { FleetKeyTarget } from "../../../src/core/side/detailScreens";
import { itemUnder, openFleetChat, openPanelItem, openerAmong, openerMark, screenOf, shownOf, sideScreenOf, stateFor, topKey } from "../../../src/core/side/screens";
import type { Marked, SideScreen } from "../../../src/core/side/screens";
import type { FleetShown } from "../../../src/core/side/shown";
import type { JsonValue } from "../../../src/core/wire/json";
import { fleetFixture, scriptFleet } from "../../support/fleetFixture";
import { IDS } from "../../support/fleetSamples";

// The four screens, each of the sample fleet's own.
const SCREENS: SideScreen[] = [{ type: "pane", sessionId: IDS.ares }, { type: "session", id: IDS.ares }, { type: "steward", name: "nix-steward" },
  { type: "topic", channel: "nix-config" }];

describe("the plan's own cases", () => {
  it("aStateNamesItsScreenByIdentifiersAlone", () => {
    expect(sideScreenOf({ v: 1 })).toBeNull();
    expect(sideScreenOf({ v: 1, item_id: "qna:2b3b5c56de32" })).toBeNull();
    expect(sideScreenOf({ v: 1, item_id: "qna:2b3b5c56de32", session_id: IDS.ares, view: "pane" })).toEqual({ type: "pane", sessionId: IDS.ares });
    expect(sideScreenOf({ v: 1, session_id: IDS.ares, view: "session" })).toEqual({ type: "session", id: IDS.ares });
    expect(sideScreenOf({ v: 1, session_id: IDS.ares })).toBeNull();                          // an id with no word for its screen
    expect(sideScreenOf({ v: 1, steward: "nix-steward" })).toEqual({ type: "steward", name: "nix-steward" });
    expect(sideScreenOf({ v: 1, topic: "nix-config" })).toEqual({ type: "topic", channel: "nix-config" });
    const screens: SideScreen[] = [{ type: "pane", sessionId: IDS.ares }, { type: "session", id: IDS.ares }, { type: "steward", name: "nix-steward" }, { type: "topic", channel: "nix-config" }];
    for (const screen of screens) {
      expect(cleanHistoryState(stateFor(screen))).toEqual(stateFor(screen));                  // nothing in it but what D17 allows
      expect(sideScreenOf(stateFor(screen))).toEqual(screen);
      for (const value of Object.values(stateFor(screen))) expect(String(value)).toMatch(/^[0-9a-z:+-]+$/);
    }
    expect(stateFor({ type: "pane", sessionId: IDS.ares }, { v: 1, item_id: "qna:2b3b5c56de32" })).toEqual({ v: 1, item_id: "qna:2b3b5c56de32", session_id: IDS.ares, view: "pane" });
    expect([shownOf(screens[0]!), shownOf(screens[1]!), shownOf(null)]).toEqual([null, { type: "session", id: IDS.ares }, null]);
  });

  // Each state is written out whole, key for key: W2 pushes the first two
  // from an item's screen, and a state with a key more or a key less would be
  // another screen to `pushStep`.
  it("eachScreensStateIsItsIdentifierAndItsWordAndNothingElse", () => {
    expect(SCREENS.map((screen) => stateFor(screen))).toStrictEqual([
      { v: 1, session_id: IDS.ares, view: "pane" },
      { v: 1, session_id: IDS.ares, view: "session" },
      { v: 1, steward: "nix-steward" },
      { v: 1, topic: "nix-config" },
    ]);
    // Only a pane takes anything of the entry under it, and of that entry only the id of its item.
    const under: HistoryState = { v: 1, item_id: "qna:2b3b5c56de32", session_id: IDS.andoria, steward: "nix-steward", topic: "fleet", view: "session", from: "item", scroll: 120 };
    expect(stateFor(SCREENS[0]!, under)).toStrictEqual({ v: 1, item_id: "qna:2b3b5c56de32", session_id: IDS.ares, view: "pane" });
    expect(stateFor(SCREENS[0]!, { v: 1, session_id: IDS.andoria, view: "session" })).toStrictEqual({ v: 1, session_id: IDS.ares, view: "pane" });
    for (const screen of SCREENS.slice(1)) expect(stateFor(screen, under)).toStrictEqual(stateFor(screen));
  });

  // The pre-flight's ruling E11: every one of the four is a screen pushed
  // over another, so the way back from it is the browser's own Back and a
  // push of it at the path already shown is an entry.
  it("everyScreensStateIsOneOfAScreenPushedOverAnother", () => {
    for (const screen of SCREENS) expect(pushedOver(stateFor(screen)), screen.type).toBe(true);
    expect(pushedOver(stateFor(SCREENS[0]!, { v: 1, item_id: "qna:2b3b5c56de32" }))).toBe(true);
  });

  it("theFirstWordOfAStateThatNamesTwoScreensDecides", () => {
    // A view with no session's id names no session's screen, and what else the state holds is read.
    expect(sideScreenOf({ v: 1, view: "pane" })).toBeNull();
    expect(sideScreenOf({ v: 1, view: "session" })).toBeNull();
    expect(sideScreenOf({ v: 1, view: "pane", steward: "nix-steward" })).toEqual({ type: "steward", name: "nix-steward" });
    expect(sideScreenOf({ v: 1, session_id: IDS.ares, steward: "nix-steward" })).toEqual({ type: "steward", name: "nix-steward" });
    expect(sideScreenOf({ v: 1, session_id: IDS.ares, view: "pane", steward: "nix-steward", topic: "fleet" })).toEqual({ type: "pane", sessionId: IDS.ares });
    expect(sideScreenOf({ v: 1, session_id: IDS.ares, view: "session", topic: "fleet" })).toEqual({ type: "session", id: IDS.ares });
    expect(sideScreenOf({ v: 1, steward: "nix-steward", topic: "fleet" })).toEqual({ type: "steward", name: "nix-steward" });
    // Where a screen was opened from, and its own number, name no screen.
    expect(sideScreenOf({ v: 1, item_id: "chat:e6f7a8b9-1794060000", from: "item", scroll: 120 })).toBeNull();
  });

  it("aScreenShowsTheFleetByItsOwnIdentifierAndAPaneShowsNoneOfIt", () => {
    expect(SCREENS.map(shownOf)).toEqual([null, { type: "session", id: IDS.ares }, { type: "steward", name: "nix-steward" }, { type: "topic", channel: "nix-config" }]);
    // And back: what the model is shown is the screen that shows it; the Fleet's own is no side screen.
    const shown: FleetShown[] = [{ type: "fleet" }, { type: "session", id: IDS.ares }, { type: "steward", name: "nix-steward" }, { type: "topic", channel: "nix-config" }];
    expect(shown.map(screenOf)).toEqual([null, SCREENS[1], SCREENS[2], SCREENS[3]]);
    for (const screen of SCREENS.slice(1)) expect(screenOf(shownOf(screen)!)).toEqual(screen);
  });

  // What stands on top beside the Fleet's list, as a chat's arrival compares
  // it: one word for nothing there, and each screen by its kind and its
  // identifier, so that no two screens read alike and none reads as nothing.
  it("whatStandsOnTopIsNamedByItsKindAndItsIdentifier", () => {
    expect(topKey(null)).toBe("list");
    expect(SCREENS.map(topKey)).toEqual(["pane:" + IDS.ares, "session:" + IDS.ares, "steward:nix-steward", "topic:nix-config"]);
    expect(new Set([topKey(null), ...SCREENS.map(topKey)]).size).toBe(5);
  });
});

// The chat a row or a detail of the fleet opens (S7.8, S11; the pre-flight's
// ruling E21): one function for the list's key and for a detail's button.
// hera is asked through the fleet's model; a line goes to the page's notice,
// which is the session's passing line; and the chat's screen is pushed only
// once every wait is behind it, while what was on top when it was asked is
// still on top and the page may show text.
describe("the chat a screen of the fleet opens: the plan's own cases", () => {
  const CHAT = "chat:" + IDS.andoria, TAG = "0123456789abcdef";

  // A session as the function reads it: the fixture's fleet, with a chat for
  // every session hera is asked for; a tag for every chat, unless `tag` says
  // otherwise; and what was set on the line, pushed and asked, noted.
  async function fixture(given: { tag?: (chatId: string) => Promise<TagFound> } = {}) {
    const { f, model } = await fleetFixture();
    scriptFleet(f);
    f.on("POST", "/v1/chats", { status: 200, json: { chat_id: CHAT, created: true } });
    await model.show({ type: "fleet" });
    const pushed: [Route, JsonValue][] = [], tagsAsked: string[] = [];
    const session = {
      fleet: model, line: new Cell<string | null>(null), shows: new Cell<boolean>(true),
      heldChatPushed: new Cell<HeldChatReturn | null>({ itemId: "qna:2b3b5c56de32", chatId: "chat:1" }),
      tagOf: (chatId: string): Promise<TagFound> => {
        tagsAsked.push(chatId);
        return given.tag === undefined ? Promise.resolve({ tag: TAG, line: null }) : given.tag(chatId);
      },
    };
    const push = (to: Route, state: JsonValue): void => void pushed.push([to, state]);
    const target = keyTargetOf(model, { type: "session", id: IDS.andoria })!;
    const chats = (): number => f.requests.filter((request) => request.method === "POST" && request.path === "/v1/chats").length;
    return { f, model, session, push, pushed, tagsAsked, target, chats };
  }

  it("aChatHeraOpensIsPushedAtItsTagWithItsIdAndNoWordOfWhereItCameFrom", async () => {
    const s = await fixture();
    await openFleetChat(s.session, s.target, () => "list", s.push);
    expect(s.pushed).toStrictEqual([[{ name: "item", tag: TAG }, { v: 1, item_id: CHAT }]]);
    expect(s.tagsAsked).toEqual([CHAT]);
    // The chat was opened unheld: no held Chat's return stands over it.
    expect([s.session.heldChatPushed.get(), s.session.line.get(), s.chats()]).toEqual([null, null, 1]);
  });

  it("aTargetWithNoSessionSaysSoOnThePagesNoticeAndAsksNothing", async () => {
    const s = await fixture();
    const none: FleetKeyTarget = { chatSession: null, positron: false, pane: null };
    await openFleetChat(s.session, none, () => "list", s.push);
    expect([s.session.line.get(), s.pushed, s.chats(), s.tagsAsked]).toEqual(["Chat with this session in the pane for now.", [], 0, []]);
    // What a held Chat's return was is left as it stood: nothing was pushed.
    expect(s.session.heldChatPushed.get()).toEqual({ itemId: "qna:2b3b5c56de32", chatId: "chat:1" });
  });

  it("aRefusedOpeningsLineIsHerasAsItStandsAndNothingIsPushed", async () => {
    const s = await fixture();
    s.f.on("POST", "/v1/chats", { status: 503, json: { error: { code: "restarting", reason: "hera is restarting.", retry_after_s: null, details: null } } });
    await openFleetChat(s.session, s.target, () => "list", s.push);
    expect([s.session.line.get(), s.pushed, s.tagsAsked]).toEqual(["hera is restarting.", [], []]);
  });

  // The line is the session's own for a path it could not have (`tagOf`): that the item opens when hera answers, or
  // hera's own for a read it refused for its rate. Either is said as it stands, and nothing is pushed.
  it("aChatWhosePathCannotBeHadSaysTheLineItIsGivenAndPushesNothing", async () => {
    for (const line of ["Offline: that item opens when hera answers.", "Too many requests: wait 1 s."]) {
      const s = await fixture({ tag: () => Promise.resolve({ tag: null, line }) });
      await openFleetChat(s.session, s.target, () => "list", s.push);
      expect([s.session.line.get(), s.pushed]).toEqual([line, []]);
    }
  });

  // S11: a chat asked beside one screen never comes over another that John has opened meanwhile, nor once the Fleet's screen has gone.
  it("aChatAskedBesideOneScreenNeverComesOverAnother", async () => {
    for (const [asked, now] of [["list", "session:" + IDS.ares], ["session:" + IDS.andoria, "list"], ["list", null]] as const) {
      const s = await fixture();
      let top: string | null = asked;
      await openFleetChat(s.session, s.target, () => top, s.push);
      expect(s.pushed, asked).toHaveLength(1);                             // nothing changed: it arrives
      const again = await fixture({ tag: (): Promise<TagFound> => {
        top = now;
        return Promise.resolve({ tag: TAG, line: null });
      } });
      top = asked;
      await openFleetChat(again.session, again.target, () => top, again.push);
      expect([again.pushed, again.session.line.get()], String(now)).toEqual([[], null]);
      expect(again.session.heldChatPushed.get(), String(now)).not.toBeNull();
    }
  });

  // The fix wave of W4 (X2, m19): two presses of Chat while hera has yet to
  // answer the first, the foot's button and the key C, or the key twice. The
  // fleet's model gives the second asking the first one's, so hera is asked
  // once; both askers then go on, and the second push is to the path the
  // first already shows, for which the page writes no entry (pushStep).
  it("twoPressesOfChatPostOnceAndPushOnce", async () => {
    const s = await fixture();
    let answer: () => void = () => undefined;
    const answered = new Promise<void>((resolve) => { answer = resolve; });
    s.f.on("POST", "/v1/chats", async () => {
      await answered;
      return { status: 200, json: { chat_id: CHAT, created: true } };
    });
    // The page as its history stands: on the Fleet's list, and each push judged as the page judges it.
    let shown: Route = { name: "fleet" }, entry: HistoryState = { v: 1 }, entries = 0;
    const push = (to: Route, state: JsonValue): void => {
      s.push(to, state);
      if (pushStep(shown, to, state, null, entry).entry) entries += 1;
      shown = to;
      entry = cleanHistoryState(state);
    };
    const first = openFleetChat(s.session, s.target, () => "list", push), second = openFleetChat(s.session, s.target, () => "list", push);
    await Promise.resolve();
    answer();
    await Promise.all([first, second]);
    expect([s.chats(), s.tagsAsked, entries, s.session.line.get()]).toEqual([1, [CHAT, CHAT], 1, null]);
    expect(s.pushed).toStrictEqual([[{ name: "item", tag: TAG }, { v: 1, item_id: CHAT }], [{ name: "item", tag: TAG }, { v: 1, item_id: CHAT }]]);
    // A press once that chat has opened asks hera again: nothing was kept of the first asking.
    s.f.on("POST", "/v1/chats", { status: 200, json: { chat_id: CHAT, created: false } });
    await openFleetChat(s.session, s.target, () => "list", push);
    expect([s.chats(), entries]).toEqual([2, 1]);
  });

  // The ruling E21's one test: the check is made with every wait behind it.
  it("aPageThatMayShowTextNoLongerOnceTheTagIsHadPushesNothing", async () => {
    const s = await fixture({ tag: (): Promise<TagFound> => {
      s.session.shows.set(false);
      return Promise.resolve({ tag: TAG, line: null });
    } });
    await openFleetChat(s.session, s.target, () => "list", s.push);
    expect([s.pushed, s.session.line.get(), s.tagsAsked]).toEqual([[], null, [CHAT]]);
    // And one that may not show text while hera is asked, but may again by then, pushes.
    const back = await fixture({ tag: (): Promise<TagFound> => {
      back.session.shows.set(true);
      return Promise.resolve({ tag: TAG, line: null });
    } });
    back.session.shows.set(false);
    await openFleetChat(back.session, back.target, () => "list", back.push);
    expect(back.pushed).toHaveLength(1);
  });
});

// The item a panel of a detail opens by its title (the pre-flight's ruling
// E14): the item's own screen, where every escape is. Its path is had of the
// session, which may ask hera, so it is pushed only while the detail it was
// asked on still stands on top; and where no path can be had the page's
// notice says so. Where the detail stands over that very item, the title is
// the way back to it (the fix wave's X10).
describe("the item a detail's panel opens: the plan's own cases", () => {
  const ITEM = "qna:2b3b5c56de32", TAG = "0123456789abcdef", DETAIL = "session:" + IDS.ares;

  function fixture(tag: (id: string) => Promise<TagFound> = () => Promise.resolve({ tag: TAG, line: null })) {
    const pushed: [Route, JsonValue][] = [], asked: string[] = [], backs: string[] = [];
    const session = { line: new Cell<string | null>(null), tagOf: (id: string): Promise<TagFound> => {
      asked.push(id);
      return tag(id);
    } };
    return { session, pushed, asked, backs, push: (to: Route, state: JsonValue): void => void pushed.push([to, state]), back: (): void => void backs.push("back") };
  }

  it("aPanelsItemIsPushedAtItsTagWithItsIdAndNothingElse", async () => {
    const s = fixture();
    await openPanelItem(s.session, ITEM, () => DETAIL, s.push, null, s.back);
    expect(s.pushed).toStrictEqual([[{ name: "item", tag: TAG }, { v: 1, item_id: ITEM }]]);
    expect([s.asked, s.session.line.get(), s.backs]).toEqual([[ITEM], null, []]);
  });

  // X10 of W4's fix wave (m29). A detail opened from an item's own header
  // lies over that item's route, and lists that item among its open ones: the
  // usual way to meet its panel. A push to the path already in front, with a
  // state that is no pushed screen's, writes no entry (pushStep), so the
  // title did nothing and the detail stayed on top. There the open is the way
  // back, the browser's own, and nothing is pushed.
  it("aPanelOfTheItemUnderTheDetailGoesBackToIt", async () => {
    const s = fixture();
    await openPanelItem(s.session, ITEM, () => DETAIL, s.push, TAG, s.back);
    expect([s.backs, s.pushed, s.asked, s.session.line.get()]).toEqual([["back"], [], [ITEM], null]);
    // Why a push could not do it: over the item's own path the page writes no entry for that state, with the item in front or after its pass moved on.
    const over: Route = { name: "item", tag: TAG }, detail = stateFor({ type: "session", id: IDS.ares });
    expect([pushStep(over, over, { v: 1, item_id: ITEM }, { tag: TAG }, detail).entry, pushStep(over, over, { v: 1, item_id: ITEM }, { tag: "fedcba9876543210" }, detail).entry])
      .toEqual([false, false]);
    // The same from a steward's detail over the item.
    const steward = fixture();
    await openPanelItem(steward.session, ITEM, () => "steward:nix-steward", steward.push, TAG, steward.back);
    expect([steward.backs, steward.pushed]).toEqual([["back"], []]);
  });

  it("aPanelOfAnotherItemIsPushed", async () => {
    // The detail lies over another item's route, over none (the Fleet's or the stream's), or over an item whose screen has moved on.
    for (const under of ["fedcba9876543210", null, ""]) {
      const s = fixture();
      await openPanelItem(s.session, ITEM, () => DETAIL, s.push, under, s.back);
      expect([s.pushed, s.backs], String(under)).toStrictEqual([[[{ name: "item", tag: TAG }, { v: 1, item_id: ITEM }]], []]);
    }
  });

  it("aPanelAskedForOnAScreenThatHasGoneDoesNeither", async () => {
    for (const under of [TAG, null]) {
      for (const now of ["list", "steward:nix-steward", null]) {
        let top: string | null = DETAIL;
        const s = fixture(() => {
          top = now;
          return Promise.resolve({ tag: TAG, line: null });
        });
        await openPanelItem(s.session, ITEM, () => top, s.push, under, s.back);
        expect([s.pushed, s.backs, s.session.line.get()], String(under) + " " + String(now)).toEqual([[], [], null]);
      }
    }
    // Nor does one whose path cannot be had: the line is said, and the detail stands.
    const s = fixture(() => Promise.resolve({ tag: null, line: "Offline: that item opens when hera answers." }));
    await openPanelItem(s.session, ITEM, () => DETAIL, s.push, TAG, s.back);
    expect([s.pushed, s.backs, s.session.line.get()]).toEqual([[], [], "Offline: that item opens when hera answers."]);
  });

  // Which item a side screen stands over is the route's, and only while the
  // item's screen under it still has that item in front: the route keeps the
  // tag its pass began at while the pass moves on (pushStep), and Back from
  // a detail over a pass that has moved on shows the item the pass is at,
  // not the route's. There the title is no way back, and is pushed as before.
  it("theItemUnderASideScreenIsTheRoutesWhileItsScreenStillShowsIt", () => {
    const route: Route = { name: "item", tag: TAG };
    expect([itemUnder(route, { tag: TAG }), itemUnder(route, null)]).toEqual([TAG, TAG]);
    expect([itemUnder(route, { tag: "fedcba9876543210" }), itemUnder(route, { tag: null })]).toEqual([null, null]);
    for (const other of [{ name: "fleet" }, { name: "stream" }, { name: "history" }, { name: "settings" }] as Route[])
      expect([itemUnder(other, { tag: TAG }), itemUnder(other, null)], other.name).toEqual([null, null]);
  });

  // As for a chat: the session's own line for a path it could not have, hera's for a refused read among them, is said as it stands.
  it("anItemWhosePathCannotBeHadSaysTheLineItIsGivenAndPushesNothing", async () => {
    for (const line of ["Offline: that item opens when hera answers.", "Too many requests: wait 1 s."]) {
      const s = fixture(() => Promise.resolve({ tag: null, line }));
      await openPanelItem(s.session, ITEM, () => DETAIL, s.push, null, s.back);
      expect([s.session.line.get(), s.pushed, s.backs]).toEqual([line, [], []]);
    }
  });

  it("anItemAskedOnOneScreenNeverComesOverAnother", async () => {
    for (const now of ["list", "steward:nix-steward", null]) {
      let top: string | null = DETAIL;
      const s = fixture(() => {
        top = now;
        return Promise.resolve({ tag: TAG, line: null });
      });
      await openPanelItem(s.session, ITEM, () => top, s.push, null, s.back);
      expect([s.pushed, s.backs, s.session.line.get()], String(now)).toEqual([[], [], null]);
    }
  });
});

// The control that opened a pushed screen, found again once that screen has
// gone (section 8): Back returns the focus to the row or the control that
// opened it. The screen under a pushed one is often drawn anew, so the
// control is found by what it says of itself, its test id and the row it
// stands in, and never kept as an element alone.
describe("the control that opened a pushed screen: the plan's own cases", () => {
  // An element as these read it: its attributes, and the nearest element about it that has the attribute a selector names.
  function el(attributes: Record<string, string>, row: Marked | null = null): Marked {
    return { getAttribute: (name) => attributes[name] ?? null, closest: (selector) => (selector === "[data-row]" ? row : null) };
  }
  const rowOf = (key: string): Marked => el({ "data-row": key });

  it("aControlIsMarkedByItsTestIdAndTheRowItStandsIn", () => {
    expect(openerMark(el({ "data-testid": "row-open" }, rowOf("session:" + IDS.ares)))).toEqual({ testid: "row-open", row: "session:" + IDS.ares });
    expect(openerMark(el({ "data-testid": "item-asker" }))).toEqual({ testid: "item-asker", row: null });
    // What says nothing of itself cannot be found again, and neither can no element.
    expect([openerMark(el({ class: "btn" }, rowOf("topic:fleet"))), openerMark(null)]).toEqual([null, null]);
  });

  it("theControlIsFoundAgainAmongThoseDrawnByItsMarkAndNoOther", () => {
    const ares = el({ "data-testid": "row-open" }, rowOf("session:" + IDS.ares)), andoria = el({ "data-testid": "row-open" }, rowOf("session:" + IDS.andoria));
    const asker = el({ "data-testid": "item-asker" }), other = el({ "data-testid": "detail-chat" }, rowOf("session:" + IDS.ares));
    const drawn = [other, andoria, ares, asker];
    expect(openerAmong(drawn, { testid: "row-open", row: "session:" + IDS.ares })).toBe(ares);
    expect(openerAmong(drawn, { testid: "row-open", row: "session:" + IDS.andoria })).toBe(andoria);
    expect(openerAmong(drawn, { testid: "item-asker", row: null })).toBe(asker);
    // The first of two that say the same; and none where the row has gone, the control stands in no row, or nothing is drawn.
    expect(openerAmong([ares, el({ "data-testid": "row-open" }, rowOf("session:" + IDS.ares))], { testid: "row-open", row: "session:" + IDS.ares })).toBe(ares);
    expect([openerAmong(drawn, { testid: "row-open", row: "topic:fleet" }), openerAmong(drawn, { testid: "row-open", row: null }), openerAmong([], { testid: "item-asker", row: null })])
      .toEqual([null, null, null]);
  });
});
