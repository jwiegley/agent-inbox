// John's own quick replies over a chat's composer (the look-and-feel
// addendum, section 8; the pre-flight's D22): when the strip is drawn, and
// when its chips take no tap. It never stands in place of, or beside, a
// question's own answers, so that one tap cannot be taken for the answer to
// a question on screen. This client's own cases: the native app has no such
// strip, and no Swift test names one.
import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { chatEntries } from "../../../src/core/chat/entries";
import { ChatModel } from "../../../src/core/chat/model";
import type { ChatView } from "../../../src/core/chat/model";
import { chipsWait, ownReplies } from "../../../src/core/chat/replies";
import { AnswerFlow } from "../../../src/core/item/answerFlow";
import { GatewayClient } from "../../../src/core/net/client";
import { SETTLE_MS } from "../../../src/core/settle";
import { openDb } from "../../../src/core/store/db";
import { DraftStore } from "../../../src/core/store/drafts";
import { MarksStore } from "../../../src/core/store/marks";
import { Outbox } from "../../../src/core/store/outbox";
import type { ChatMessage } from "../../../src/core/wire/events";
import { decodeItem } from "../../../src/core/wire/item";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { handover, rawMessagesOf } from "../../support/chat";
import { TestClock } from "../../support/clock";
import { GENERATOR_B64URL, T0, scalarOneKey } from "../../support/keys";
import { TestLocks } from "../../support/locks";
import { fixture } from "../../support/node";
import { ScriptedFetch } from "../../support/scriptedFetch";

const LIST = ["Go ahead", "Not now", "Show me the whole diff before you commit"];

// A listed chat that takes text, its composer empty, with the keys of `over` in place of its own.
function view(over: Partial<ChatView> = {}): ChatView {
  return { id: "chat:e6f7a8b9-1794060000", title: "archive-migrate", navigationTitle: "archive-migrate", positron: false, listed: true, more: false,
    entries: chatEntries(handover, "UTC"), firstUnreadId: null, draft: "", bottom: { type: "doneForNow" }, quickReplies: [], liveLine: null, prompt: null, line: null,
    leaveTitle: "Done for now", waits: false, sendWaits: false, ...over };
}

// John's message of the handover chat in the state `state`.
function johns(state: string): ChatMessage {
  const held = handover[2]!;
  return { ...held, delivery: { ...held.delivery!, state } };
}

describe("John's own quick replies", () => {
  it("theStripIsHisListInItsOrderWhileNothingOfAQuestionsOwnStands", () => {
    expect(ownReplies(view(), false, LIST, false)).toEqual({ words: LIST, disabled: false });
    // The list is handed on as it is, and never the list itself.
    expect(ownReplies(view(), false, LIST, false).words).not.toBe(LIST);
    // Nothing while the chat shows chips of its own, while a pinned panel offers options, and for an empty list.
    expect(ownReplies(view({ quickReplies: ["Yes", "No"] }), false, LIST, false).words).toEqual([]);
    expect(ownReplies(view(), true, LIST, false).words).toEqual([]);
    expect(ownReplies(view(), false, [], false)).toEqual({ words: [], disabled: false });
    // A Positron chat has the strip as any other: the list is John's own.
    expect(ownReplies(view({ positron: true }), false, LIST, false)).toEqual({ words: LIST, disabled: false });
  });

  it("theChipsTakeNoTapWhileTheComposerHoldsTextASendIsOnItsWayTheBottomWaitsOrTheChatTakesNoText", () => {
    const disabled = (over: Partial<ChatView>, sending: boolean = false): boolean => ownReplies(view(over), false, LIST, sending).disabled;
    expect(disabled({})).toBe(false);
    expect(disabled({ bottom: { type: "next" } })).toBe(false);
    // The composer holds text: Send is the control, and a reply would go beside what he writes.
    expect(disabled({ draft: "And the cache size?", bottom: { type: "send" } })).toBe(true);
    expect(disabled({ draft: " " })).toBe(true);
    // A send is on its way: from the tap, which the screen says, and through its hold, which the list shows.
    expect(disabled({}, true)).toBe(true);
    expect(disabled({ entries: chatEntries([...handover.slice(0, 2), johns("in_hold")], "UTC") })).toBe(true);
    for (const settled of ["sending", "sent", "held_unsent", "refused", "cancelled"])
      expect(disabled({ entries: chatEntries([...handover.slice(0, 2), johns(settled)], "UTC") }), settled).toBe(false);
    // The bottom waits (D4).
    expect(disabled({ waits: true })).toBe(true);
    // The chat takes no text: it needs the pane, or it is not listed.
    expect(disabled({ bottom: { type: "needsPane", reason: "Answer in the pane." } })).toBe(true);
    expect(disabled({ listed: false, entries: [] })).toBe(true);
    // The words stand all the same: a strip that takes no tap is drawn so, and not taken away.
    expect(ownReplies(view({ waits: true }), false, LIST, false).words).toEqual(LIST);
  });
});

// The fix wave's W3, rule (2): the chat's own chips, hera's words, are held
// by the function John's own strip is held by, through the hold of a message
// of his: hera keeps its chips until the session's next message, and takes a
// second message as readily as the first.
describe("the chat's own chips", () => {
  it("theChatsOwnChipsWaitWithTheBottomWhileASendIsOnItsWayAndThroughItsHold", () => {
    const chips = { quickReplies: ["Yes", "No"] };
    expect(chipsWait(view(chips), false)).toBe(false);
    expect(chipsWait(view({ ...chips, bottom: { type: "next" } }), false)).toBe(false);
    // The bottom waits (D4), and a write of the bottom's is under way.
    expect(chipsWait(view({ ...chips, waits: true }), false)).toBe(true);
    expect(chipsWait(view(chips), true)).toBe(true);
    // The list shows a message of John's in its hold, and in no other state.
    expect(chipsWait(view({ ...chips, entries: chatEntries([...handover.slice(0, 2), johns("in_hold")], "UTC") }), false)).toBe(true);
    for (const settled of ["sending", "sent", "held_unsent", "refused", "cancelled"])
      expect(chipsWait(view({ ...chips, entries: chatEntries([...handover.slice(0, 2), johns(settled)], "UTC") }), false), settled).toBe(false);
  });
});

// The fix wave's W8: the strip follows the chat's model. A new agent message
// is a move of the chat's bottom, which the model's view says (`waits`), and
// the strip reads it there: a reply tapped as a message of the agent's is
// drawn would go under a message John has not read.
describe("John's own quick replies under a chat's model", () => {
  const CHAT = "chat:e6f7a8b9-1794060000", DEVICE = "7c1e2b9a40d3";

  // A model of the handover chat, which shows no chips of its own, over a scripted hera that lists `listed`, loaded; and its clock.
  async function modelOf(listed: unknown[]): Promise<{ model: ChatModel; clock: TestClock }> {
    const f = new ScriptedFetch(), clock = new TestClock(T0), db = await openDb(new IDBFactory());
    f.on("GET", "/v1/chats/" + CHAT + "/messages", { status: 200, json: { messages: listed, more: false } });
    const identity = { deviceId: DEVICE, privateKey: await scalarOneKey(), point: GENERATOR_B64URL };
    const client = new GatewayClient({ fetch: f.fetch, origin: "http://127.0.0.1:7444", identity: async () => identity, now: clock.now,
      setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
    const outbox = new Outbox(db, DEVICE), drafts = new DraftStore(db);
    const flow = new AnswerFlow({ client, outbox, drafts, locks: new TestLocks().port(), holdMs: () => 3000, offline: () => false, now: clock.now,
      timeZone: "UTC", deviceId: DEVICE, heldAsPositron: async () => false });
    await flow.start();
    const sample = decodeItem(parseJson(fixture("chat-handover")));
    const chat: Item = { ...sample, chat: sample.chat === null ? null : { ...sample.chat, quick_replies: [] } };
    const model = new ChatModel(chat, { flow, outbox, drafts, marks: new MarksStore(db, clock.now), stored: () => null,
      whole: async () => ({ item: null, live: true }), marksOf: () => 0, offline: () => false, offlineLine: () => "Offline", mayShowPositronText: () => true,
      now: clock.now, timeZone: "UTC", setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
    await model.load();
    return { model, clock };
  }

  it("theStripTakesNoTapForASettleTimeAfterAnAgentMessageJoins", async () => {
    const { model, clock } = await modelOf(rawMessagesOf(CHAT).slice(0, 2));
    await clock.advance(SETTLE_MS);
    const strip = (): { words: string[]; disabled: boolean } => ownReplies(model.view.get(), false, LIST, false);
    expect([model.view.get().quickReplies, strip()]).toEqual([[], { words: LIST, disabled: false }]);
    // An agent message joins, with no chips of the chat's own: the strip stands, and takes no tap until the bottom has had its time.
    model.changed({ messages: [handover[3]!], resynced: false, unread: false });
    expect([model.view.get().waits, strip()]).toEqual([true, { words: LIST, disabled: true }]);
    await clock.advance(SETTLE_MS - 1);
    expect(strip().disabled).toBe(true);
    await clock.advance(1);
    expect(strip()).toEqual({ words: LIST, disabled: false });
  });
});
