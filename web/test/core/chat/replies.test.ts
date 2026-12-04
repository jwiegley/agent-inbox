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
import { chipsDrawn, chipsSettle, chipsWait, ownReplies, watchOwnReplies } from "../../../src/core/chat/replies";
import type { OwnReplies } from "../../../src/core/chat/replies";
import { AnswerFlow } from "../../../src/core/item/answerFlow";
import { GatewayClient } from "../../../src/core/net/client";
import { Cell } from "../../../src/core/observe";
import { SETTLE_MS } from "../../../src/core/settle";
import { REST_MS } from "../../../src/core/stream/stillness";
import { openDb } from "../../../src/core/store/db";
import { DraftStore } from "../../../src/core/store/drafts";
import { MarksStore } from "../../../src/core/store/marks";
import { Outbox } from "../../../src/core/store/outbox";
import { DEFAULT_SETTINGS } from "../../../src/core/store/settings";
import type { Settings } from "../../../src/core/store/settings";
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
    leaveTitle: "Done for now", queued: false, offersPane: false, waits: false, sendWaits: false, standing: null, ...over };
}

// John's message of the handover chat in the state `state`.
function johns(state: string): ChatMessage {
  const held = handover[2]!;
  return { ...held, delivery: { ...held.delivery!, state } };
}

describe("John's own quick replies", () => {
  it("theStripIsHisListInItsOrderWhileNothingOfAQuestionsOwnStands", () => {
    expect(ownReplies(view(), false, LIST, false)).toEqual({ words: LIST, disabled: false, settling: false });
    // The list is handed on as it is, and never the list itself.
    expect(ownReplies(view(), false, LIST, false).words).not.toBe(LIST);
    // Nothing while the chat shows chips of its own, while a pinned panel offers options, and for an empty list.
    expect(ownReplies(view({ quickReplies: ["Yes", "No"] }), false, LIST, false).words).toEqual([]);
    expect(ownReplies(view(), true, LIST, false).words).toEqual([]);
    expect(ownReplies(view(), false, [], false)).toEqual({ words: [], disabled: false, settling: false });
    // A Positron chat has the strip as any other: the list is John's own.
    expect(ownReplies(view({ positron: true }), false, LIST, false)).toEqual({ words: LIST, disabled: false, settling: false });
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
    // And while a message of his waits in the outbox, which the list does not show (W7's Task 22).
    expect(disabled({ queued: true })).toBe(true);
    // The bottom waits (D4).
    expect(disabled({ waits: true })).toBe(true);
    // The chat takes no text: it needs the pane, or it is not listed.
    expect(disabled({ bottom: { type: "needsPane", reason: "Answer at the terminal." } })).toBe(true);
    expect(disabled({ listed: false, entries: [] })).toBe(true);
    // The words stand all the same: a strip that takes no tap is drawn so, and not taken away.
    expect(ownReplies(view({ waits: true }), false, LIST, false).words).toEqual(LIST);
  });

  // John's word of 2026-12-02 (the page flickers at each update): a strip that takes no tap only because the bottom moved a moment ago is drawn as ready.
  it("theStripSettlesOnlyWhereTheBottomsWaitIsAllThatHoldsIt", () => {
    const settling = (over: Partial<ChatView>, sending: boolean = false): boolean => ownReplies(view(over), false, LIST, sending).settling;
    expect([settling({}), settling({ waits: true }), settling({ waits: true, bottom: { type: "next" } })]).toEqual([false, true, true]);
    // Anything else that holds the strip is drawn, the bottom's wait beside it or not: his text, a send, a hold, the outbox, a chat that takes no text, a switch.
    expect(settling({ waits: true, draft: "And the cache size?", bottom: { type: "send" } })).toBe(false);
    expect(settling({ waits: true }, true)).toBe(false);
    expect(settling({ waits: true, entries: chatEntries([...handover.slice(0, 2), johns("in_hold")], "UTC") })).toBe(false);
    expect(settling({ waits: true, queued: true })).toBe(false);
    expect(settling({ waits: true, bottom: { type: "needsPane", reason: "Answer at the terminal." } })).toBe(false);
    expect(settling({ waits: true, listed: false, entries: [] })).toBe(false);
    expect(settling({ waits: true, standing: "Answers paused on hera." })).toBe(false);
    // A strip that is not drawn, or has no word, settles nothing.
    expect([ownReplies(view({ waits: true }), true, LIST, false), ownReplies(view({ waits: true }), false, [], false)])
      .toEqual([{ words: [], disabled: false, settling: false }, { words: [], disabled: false, settling: false }]);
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
    // A message of John's waits in the outbox, where the list shows none of it (W7's Task 22).
    expect(chipsWait(view({ ...chips, queued: true }), false)).toBe(true);
    // They settle, and are drawn as ready, only where the bottom's wait is all that holds them.
    expect([chipsSettle(view(chips), false), chipsSettle(view({ ...chips, waits: true }), false)]).toEqual([false, true]);
    expect([chipsSettle(view({ ...chips, waits: true }), true), chipsSettle(view({ ...chips, waits: true, queued: true }), false),
      chipsSettle(view({ ...chips, waits: true, entries: chatEntries([...handover.slice(0, 2), johns("in_hold")], "UTC") }), false)]).toEqual([false, false, false]);
  });

  // While a switch of hera's stands against the chat's sends, a chip's word would go nowhere, and neither would one of John's own. Until 2026-12-04
  // both strips stood there disabled, beside a Send that was off; that is no wait, and nothing he does in the chat ends it, so neither is drawn
  // (J141 as the lead applied it).
  it("neitherStripIsDrawnWhileASwitchOfHerasStandsAgainstTheChatsSends", () => {
    const standing = "Answers paused on hera.", chips = { quickReplies: ["Yes", "No"] };
    expect([chipsDrawn(view(chips)), chipsDrawn(view({ ...chips, standing })), chipsDrawn(view({ standing }))]).toEqual([["Yes", "No"], [], []]);
    // John's own strip, in every state that would else draw it: empty, waiting, with his text.
    for (const over of [{}, { waits: true }, { draft: "And the cache size?", bottom: { type: "send" } as const }, { bottom: { type: "next" } as const }])
      expect(ownReplies(view({ ...over, standing }), false, LIST, false), JSON.stringify(over)).toEqual({ words: [], disabled: false, settling: false });
    // The reason gone, both are as they were.
    expect(ownReplies(view({}), false, LIST, false)).toEqual({ words: LIST, disabled: false, settling: false });
    // What is not drawn is held by nothing: the chips' waits read of the bottom, a send, a hold and the outbox alone.
    expect([chipsWait(view({ ...chips, standing }), false), chipsSettle(view({ ...chips, waits: true, standing }), false)]).toEqual([false, true]);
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

  // The session's message joins by no act of his: the time is the rest time, and not the settle time (J139).
  it("theStripTakesNoTapForTheRestTimeAfterAnAgentMessageJoins", async () => {
    const { model, clock } = await modelOf(rawMessagesOf(CHAT).slice(0, 2));
    await clock.advance(SETTLE_MS);
    const strip = (): OwnReplies => ownReplies(model.view.get(), false, LIST, false);
    expect([model.view.get().quickReplies, strip()]).toEqual([[], { words: LIST, disabled: false, settling: false }]);
    // An agent message joins, with no chips of the chat's own: the strip stands, and takes no tap until the bottom has had its time.
    model.changed({ messages: [handover[3]!], resynced: false, unread: false });
    expect([model.view.get().waits, model.still.until, strip()]).toEqual([true, clock.now() + REST_MS, { words: LIST, disabled: true, settling: true }]);
    await clock.advance(SETTLE_MS);
    expect(strip().disabled).toBe(true);
    await clock.advance(REST_MS - SETTLE_MS - 1);
    expect(strip().disabled).toBe(true);
    await clock.advance(1);
    expect(strip()).toEqual({ words: LIST, disabled: false, settling: false });
  });

  // W7's Task 22 (the fix wave's m25, second half): John's list is one for every chat, and its editor stands in
  // Settings, in this tab under no chat and in any other tab beside one. A change of the list that reaches a chat that
  // stands changes the words of its strip where they stood: the bottom moved, and nothing there takes a tap for a
  // settle time. Only another list is such a change: the settings are set whole for any of them.
  it("aChangeOfTheOwnListBeginsTheBottomsWait", async () => {
    const { model, clock } = await modelOf(rawMessagesOf(CHAT).slice(0, 2));
    await clock.advance(SETTLE_MS);
    const settings = new Cell<Settings>({ ...DEFAULT_SETTINGS, quick_replies: LIST });
    const strip = (): OwnReplies => ownReplies(model.view.get(), false, settings.get().quick_replies, false);
    const unwatch = watchOwnReplies(settings, () => model.ownRepliesChanged());
    expect([model.view.get().waits, strip()]).toEqual([false, { words: LIST, disabled: false, settling: false }]);
    const until = model.still.until;
    // Another setting, and the same words in a list of its own: nothing of the strip changed.
    settings.set({ ...settings.get(), hold_seconds: 5 });
    settings.set({ ...settings.get(), quick_replies: [...LIST] });
    expect([model.view.get().waits, model.still.until]).toEqual([false, until]);
    // The first reply is another word: the strip draws it, and takes no tap until the bottom has had its time.
    await clock.advance(1000);
    const edited = ["Hold on", ...LIST.slice(1)];
    settings.set({ ...settings.get(), quick_replies: edited });
    // His editor stands on another screen or in another tab: the words changed here by no act of his on this screen, and the time is the rest time (J139).
    expect([model.view.get().waits, model.still.until, strip()]).toEqual([true, clock.now() + REST_MS, { words: edited, disabled: true, settling: true }]);
    await clock.advance(SETTLE_MS);
    expect(strip().disabled).toBe(true);
    await clock.advance(REST_MS - SETTLE_MS - 1);
    expect(strip().disabled).toBe(true);
    await clock.advance(1);
    expect([model.view.get().waits, strip()]).toEqual([false, { words: edited, disabled: false, settling: false }]);
    // A reply taken out, and the order turned, are changes; and a screen that has gone is told of none.
    settings.set({ ...settings.get(), quick_replies: edited.slice(1) });
    expect(model.view.get().waits).toBe(true);
    await clock.advance(REST_MS);
    settings.set({ ...settings.get(), quick_replies: [...edited.slice(1)].reverse() });
    expect(model.view.get().waits).toBe(true);
    await clock.advance(REST_MS);
    unwatch();
    settings.set({ ...settings.get(), quick_replies: [] });
    expect(model.view.get().waits).toBe(false);
    // A closed model's bottom moves no more.
    model.close();
    const closedAt = model.still.until;
    model.ownRepliesChanged();
    expect(model.still.until).toBe(closedAt);
  });
});
