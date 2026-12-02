// The one opener of a chat that is asked for from a list (W7's Task 25;
// S6.9, S7.8, S11; C3.3, C3.4): the stream's row, an item's screen, a row of
// the History and the Fleet's list and details each asked hera for a chat by
// a copy of their own, and each copy's cases stood in its own test. They are
// one function now, and its cases stand here, once: the refusals, the lines,
// the correction a Chat on an item counts as, and what a held Chat's return
// is left as. What each list then does with the chat it was given, whether
// it still arrives and what is pushed, stays that list's and its own test's.
//
// hera is a scripted gateway under the fleet's model and a real answer flow
// (support/fleetFixture.ts), so that what a failed call means is read where
// the app reads it.
import { describe, expect, it } from "vitest";
import { openChatFromList } from "../../../src/core/app/openChat";
import type { Route } from "../../../src/core/app/routes";
import type { TagFound } from "../../../src/core/app/session";
import { openHistoryChat } from "../../../src/core/history/screen";
import type { HeldChatReturn } from "../../../src/core/item/escapeAction";
import { Cell } from "../../../src/core/observe";
import { openFleetChat } from "../../../src/core/side/screens";
import { decodeItem } from "../../../src/core/wire/item";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import type { JsonValue } from "../../../src/core/wire/json";
import { OFFLINE_LINE, fleetFixture, scriptFleet } from "../../support/fleetFixture";
import { IDS } from "../../support/fleetSamples";
import { fixture } from "../../support/node";

const CHATS = "/v1/chats", TAG = "0123456789abcdef";
// The chat hera opens for the item, and the one it holds for the session.
const ITEM_CHAT = "chat:3c4d5e6f-1793950500", SESSION_CHAT = "chat:" + IDS.andoria;
// What a held Chat's return was before the opener was asked: the opener leaves it as it stands.
const HELD: HeldChatReturn = { itemId: "qna:2b3b5c56de32", chatId: "chat:1" };
// The two lines a path that cannot be had is said with (the session's `tagOf`).
const NO_PATH = ["Offline: that item opens when hera answers.", "Too many requests: wait 1 s."] as const;
const RESTARTING = { status: 503, json: { error: { code: "restarting", reason: "hera is restarting.", retry_after_s: null, details: null } } };

// The steward's decision of the History's sample, whose Chat is the steward's
// chat, opened with nothing typed (`via` conductor).
function decision(): Item {
  const item = decodeItem(parseJson(fixture("history-decision")));
  return { ...item, escapes: { ...item.escapes, chat: { enabled: true, via: "conductor", reason: null } } };
}

// A session as the opener and the two openers of core read it: the fixture's
// fleet, shown, and its flow; hera opens ITEM_CHAT for the item's Chat and
// SESSION_CHAT for a session's; a tag for every chat, unless `tag` says
// otherwise; and what was asked of the session, pushed and posted, noted.
async function bench(given: { tag?: () => Promise<TagFound> } = {}) {
  const { f, model, flow } = await fleetFixture();
  scriptFleet(f);
  const item = decision(), chatOf = "/v1/items/" + item.id + "/chat";
  f.on("POST", chatOf, { status: 200, json: { chat_id: ITEM_CHAT, created: true } });
  f.on("POST", CHATS, { status: 200, json: { chat_id: SESSION_CHAT, created: true } });
  await model.show({ type: "fleet" });
  const asked: string[] = [], pushed: [Route, JsonValue][] = [];
  const session = {
    flow, fleet: model, line: new Cell<string | null>(null), shows: new Cell<boolean>(true), heldChatPushed: new Cell<HeldChatReturn | null>(HELD),
    chatOpenedOn: (itemId: string): Promise<void> => {
      asked.push("corrected:" + itemId);
      return Promise.resolve();
    },
    tagOf: (id: string): Promise<TagFound> => {
      asked.push("tag:" + id);
      return given.tag === undefined ? Promise.resolve({ tag: TAG, line: null }) : given.tag();
    },
  };
  const posts = (path: string): number => f.requests.filter((request) => request.method === "POST" && request.path === path).length;
  return { f, session, item, chatOf, asked, pushed, push: (to: Route, state: JsonValue): void => void pushed.push([to, state]), posts };
}

describe("the one opener of a chat asked from a list (W7, Task 25)", () => {
  it("everyListOpensAChatByTheOneOpener", async () => {
    // An item's Chat, from the stream, from the item's screen and from the History: hera opens the item's chat through the flow, and the chat comes with its tag.
    // Chat opened on an item counts as a correction of John's answer to the item (S5.6), told once hera has opened it, from whichever list it was asked.
    for (const from of ["stream", "item", "history"] as const) {
      const corrected = ["corrected:" + decision().id];
      const b = await bench();
      expect(await openChatFromList(b.session, { item: b.item, sessionId: null, from }), from).toEqual({ chatId: ITEM_CHAT, tag: TAG, line: null });
      expect([b.asked, b.posts(b.chatOf), b.posts(CHATS), b.session.line.get()], from).toEqual([[...corrected, "tag:" + ITEM_CHAT], 1, 0, null]);
      // The refusals. hera's is its own line as it stands, on the page's notice; nothing else is asked, and nothing counts as a correction.
      b.asked.splice(0);
      b.f.on("POST", b.chatOf, RESTARTING);
      expect(await openChatFromList(b.session, { item: b.item, sessionId: null, from }), from).toEqual({ chatId: null, tag: null, line: "hera is restarting." });
      expect([b.session.line.get(), b.asked], from).toEqual(["hera is restarting.", []]);
      // A call that got no answer is the flow's line for it.
      b.f.on("POST", b.chatOf, { fail: true });
      expect((await openChatFromList(b.session, { item: b.item, sessionId: null, from })).line, from).toBe("Offline");
      // An item whose Chat types into its session is no such call: refused before anything is sent, with the escape's own line.
      const sent = b.posts(b.chatOf);
      const typed: Item = { ...b.item, escapes: { ...b.item.escapes, chat: { enabled: true, via: "router-chat", reason: null } } };
      // Where the item is answered, in hera's words for it, of the item's own session and host.
      const atTerminal = "Answer at the terminal: " + String(typed.asker.title) + " on " + typed.asker.host;
      expect(typed.asker.title, "the item names its session").not.toBeNull();
      expect(await openChatFromList(b.session, { item: typed, sessionId: null, from }), from).toEqual({ chatId: null, tag: null, line: atTerminal });
      expect([b.posts(b.chatOf), b.session.line.get(), b.asked], from).toEqual([sent, atTerminal, []]);
      // The lines of a chat whose path cannot be had, each as the session gives it; the chat was opened, so the correction is told.
      for (const line of NO_PATH) {
        const lost = await bench({ tag: () => Promise.resolve({ tag: null, line }) });
        expect(await openChatFromList(lost.session, { item: lost.item, sessionId: null, from }), from + " " + line).toEqual({ chatId: null, tag: null, line });
        expect([lost.session.line.get(), lost.asked], from + " " + line).toEqual([line, [...corrected, "tag:" + ITEM_CHAT]]);
      }
      // The held chat: whatever the opener came to, what a held Chat's return was is left as it stood. Whether the chat is pushed is its list's to say.
      expect(b.session.heldChatPushed.get(), from).toBe(HELD);
    }

    // A session's chat, from the Fleet: hera is asked through the fleet's model, no item is named, and nothing counts as a correction.
    const fleet = await bench();
    expect(await openChatFromList(fleet.session, { item: null, sessionId: IDS.andoria, from: "fleet" })).toEqual({ chatId: SESSION_CHAT, tag: TAG, line: null });
    expect([fleet.asked, fleet.posts(CHATS), fleet.posts(fleet.chatOf), fleet.session.line.get()]).toEqual([["tag:" + SESSION_CHAT], 1, 0, null]);
    fleet.asked.splice(0);
    // A target with no session says so, and hera is asked nothing.
    expect(await openChatFromList(fleet.session, { item: null, sessionId: null, from: "fleet" })).toEqual({ chatId: null, tag: null, line: "Chat with this session at its terminal for now." });
    expect([fleet.session.line.get(), fleet.posts(CHATS), fleet.asked]).toEqual(["Chat with this session at its terminal for now.", 1, []]);
    fleet.f.on("POST", CHATS, RESTARTING);
    expect(await openChatFromList(fleet.session, { item: null, sessionId: IDS.andoria, from: "fleet" })).toEqual({ chatId: null, tag: null, line: "hera is restarting." });
    fleet.f.on("POST", CHATS, { fail: true });
    expect((await openChatFromList(fleet.session, { item: null, sessionId: IDS.andoria, from: "fleet" })).line).toBe(OFFLINE_LINE);
    expect([fleet.session.line.get(), fleet.asked, fleet.session.heldChatPushed.get()]).toEqual([OFFLINE_LINE, [], HELD]);
    for (const line of NO_PATH) {
      const lost = await bench({ tag: () => Promise.resolve({ tag: null, line }) });
      expect(await openChatFromList(lost.session, { item: null, sessionId: IDS.andoria, from: "fleet" }), line).toEqual({ chatId: null, tag: null, line });
      expect([lost.session.line.get(), lost.asked], line).toEqual([line, ["tag:" + SESSION_CHAT]]);
    }

    // An item's menu's Chat with the session: the session's chat is asked for, of the fleet's model as from the Fleet, and Chat was opened on the item.
    const menu = await bench();
    expect(await openChatFromList(menu.session, { item: menu.item, sessionId: IDS.andoria, from: "item" })).toEqual({ chatId: SESSION_CHAT, tag: TAG, line: null });
    expect([menu.asked, menu.posts(CHATS), menu.posts(menu.chatOf)]).toEqual([["corrected:" + menu.item.id, "tag:" + SESSION_CHAT], 1, 0]);

    // The two openers of core call it, and do with its answer only what is theirs: a line it said stands on the page's notice and nothing is pushed, with a held
    // Chat's return left as it stood; a chat it gave is pushed at its tag with its id, unheld.
    for (const line of NO_PATH) {
      const history = await bench({ tag: () => Promise.resolve({ tag: null, line }) }), side = await bench({ tag: () => Promise.resolve({ tag: null, line }) });
      await openHistoryChat(history.session, history.item, () => true, history.push);
      await openFleetChat(side.session, { chatSession: IDS.andoria, positron: false, pane: null }, () => "list", side.push);
      for (const b of [history, side]) expect([b.session.line.get(), b.pushed, b.session.heldChatPushed.get()], line).toEqual([line, [], HELD]);
    }
    const history = await bench(), side = await bench();
    history.f.on("POST", history.chatOf, RESTARTING);
    side.f.on("POST", CHATS, RESTARTING);
    await openHistoryChat(history.session, history.item, () => true, history.push);
    await openFleetChat(side.session, { chatSession: IDS.andoria, positron: false, pane: null }, () => "list", side.push);
    await openFleetChat(side.session, { chatSession: null, positron: false, pane: null }, () => "list", side.push);
    expect([history.session.line.get(), history.pushed, history.asked, history.session.heldChatPushed.get()]).toEqual(["hera is restarting.", [], [], HELD]);
    expect([side.session.line.get(), side.pushed, side.asked, side.posts(CHATS), side.session.heldChatPushed.get()])
      .toEqual(["Chat with this session at its terminal for now.", [], [], 1, HELD]);
    const opened = await bench(), beside = await bench();
    await openHistoryChat(opened.session, opened.item, () => true, opened.push);
    await openFleetChat(beside.session, { chatSession: IDS.andoria, positron: false, pane: null }, () => "list", beside.push);
    expect([opened.pushed, opened.asked, opened.session.heldChatPushed.get(), opened.session.line.get()])
      .toStrictEqual([[[{ name: "item", tag: TAG }, { v: 1, item_id: ITEM_CHAT }]], ["corrected:" + opened.item.id, "tag:" + ITEM_CHAT], null, null]);
    expect([beside.pushed, beside.asked, beside.session.heldChatPushed.get(), beside.session.line.get()])
      .toStrictEqual([[[{ name: "item", tag: TAG }, { v: 1, item_id: SESSION_CHAT }]], ["tag:" + SESSION_CHAT], null, null]);
  });

  // The fix wave's Task 54, from the parity pass's Task 25 (the coordinator's
  // ruling of 2026-11-25). The stream's row Chat told the session of no
  // correction, where the item's screen and the History told it; natively
  // the one opener told it for every list (`RootView.open`'s unheld
  // opening). A Chat opened on an item is a correction of John's answer to
  // that item (S5.6) whichever list it was asked from, told once, and only
  // once hera has opened the chat; the Fleet names no item, and tells none.
  it("aChatOpenedOnAnItemFromTheStreamsRowIsToldAsACorrectionAsFromEveryList", async () => {
    const told = async (from: "stream" | "item" | "history"): Promise<string[]> => {
      const b = await bench();
      await openChatFromList(b.session, { item: b.item, sessionId: null, from });
      return b.asked.filter((one) => one.startsWith("corrected:"));
    };
    const corrected = ["corrected:" + decision().id];
    expect([await told("stream"), await told("item"), await told("history")]).toEqual([corrected, corrected, corrected]);
    // A refused Chat from the stream's row is no correction: hera opened nothing.
    const refused = await bench();
    refused.f.on("POST", refused.chatOf, RESTARTING);
    expect(await openChatFromList(refused.session, { item: refused.item, sessionId: null, from: "stream" })).toEqual({ chatId: null, tag: null, line: "hera is restarting." });
    expect(refused.asked).toEqual([]);
    // And the Fleet's chat, which names no item, tells none.
    const fleet = await bench();
    await openChatFromList(fleet.session, { item: null, sessionId: IDS.andoria, from: "fleet" });
    expect(fleet.asked).toEqual(["tag:" + SESSION_CHAT]);
  });
});
