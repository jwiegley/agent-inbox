// The chat of any session (the system design's S7.8; C3.4, `POST /v1/chats`):
// what the call comes to, and a chat's title before anything of it is loaded.
// Groups of tests, each named for where its tests come from: a Swift file's
// tests translated, each under its Swift name, then this client's own. The
// last group is the session's keeping of a chat's model while a side screen
// stands in the chat's place (W7, Task 20), on a session of its own
// (test/support/session.ts).
//
// Where the web test differs from the Swift's, each for a rule of the web's:
// - hera's answers are scripted, in the order the Swift's fake gives them.
// - The call is the flow's (`call`), which alone reads what a failed call
//   means (the pre-flight's D11), where the Swift's is the client's.
// - There is one origin, so a call that got no answer is one POST, and the
//   scripted fetch records it, where the Swift's fake records no call that
//   neither listener took: the bodies sent are the Swift's two and that one.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7".
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import { openSessionChat, titleBeforeLoading } from "../../../src/core/chat/sessionChat";
import { AnswerFlow } from "../../../src/core/item/answerFlow";
import { kindSpoken } from "../../../src/core/lines";
import { GatewayClient } from "../../../src/core/net/client";
import { openDb } from "../../../src/core/store/db";
import { DraftStore } from "../../../src/core/store/drafts";
import { Outbox } from "../../../src/core/store/outbox";
import type { ChatModel, ChatView } from "../../../src/core/chat/model";
import { withheldForm } from "../../../src/core/wire/item";
import type { Item } from "../../../src/core/wire/item";
import { rawMessagesOf } from "../../support/chat";
import { TestClock, settle } from "../../support/clock";
import { GENERATOR_B64URL, T0, scalarOneKey } from "../../support/keys";
import { TestLocks } from "../../support/locks";
import { refusal } from "../../support/pages";
import { ScriptedFetch, withoutWriteId } from "../../support/scriptedFetch";
import type { Answer as Scripted } from "../../support/scriptedFetch";
import { STREAM, bench, change, item, live, page, recordsOf, sample, sentTo, wholeOf } from "../../support/session";
import type { Bench } from "../../support/session";

const ORIGIN = "http://127.0.0.1:7444";
const DEVICE = "7c1e2b9a40d3";
const CHATS = "/v1/chats";

// The Swift tests' sessions: `ingest-worker-5`, which hera's catalog lists, and one it does not list.
const LISTED = "7e8f9a0b-1794020000", UNLISTED = "ffffffff-1790000000";
// The connection's line, as the Swift tests give it.
const OFFLINE = "Offline \u00B7 last synced 14:20";
const offlineLine = (): string => OFFLINE;

let f: ScriptedFetch, flow: AnswerFlow;

beforeEach(async () => {
  f = new ScriptedFetch();
  const clock = new TestClock(T0), db = await openDb(new IDBFactory());
  const identity = { deviceId: DEVICE, privateKey: await scalarOneKey(), point: GENERATOR_B64URL };
  const client = new GatewayClient({ fetch: f.fetch, origin: ORIGIN, identity: async () => identity, now: clock.now, setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout });
  flow = new AnswerFlow({ client, outbox: new Outbox(db, DEVICE), drafts: new DraftStore(db), locks: new TestLocks().port(), holdMs: () => 3000,
    offline: () => false, now: clock.now, timeZone: "UTC", deviceId: DEVICE });
  await flow.start();
});

// Answers each request with the next of `answers`, in their order, and every later one with the last.
function inTurn(...answers: Scripted[]): () => Scripted {
  let next = 0;
  return () => {
    const answer = answers[Math.min(next, answers.length - 1)]!;
    next += 1;
    return answer;
  };
}

// The body of each `POST /v1/chats` sent, as its text.
// What each opening's body says beside its own `write_id` (C3.1; W7's Task 50), which every one of them names in its form.
const bodies = (): string[] => f.requests.filter((request) => request.method === "POST" && request.path === CHATS)
  .map((request) => withoutWriteId(new TextDecoder().decode(request.body)));

describe("SessionChatContractTests.swift", () => {
  it("anyListedSessionOpensItsChat", async () => {
    f.on("POST", CHATS, inTurn(
      { status: 200, json: { chat_id: "chat:7e8f9a0b-1794020000", created: true } },
      { status: 422, json: refusal("chat_unavailable", "Chat with this session at its terminal for now.") },
      { fail: true },
    ));
    expect(await openSessionChat(flow, LISTED, offlineLine)).toEqual({ chatId: "chat:7e8f9a0b-1794020000", line: null });
    expect(await openSessionChat(flow, UNLISTED, offlineLine)).toEqual({ chatId: null, line: "Chat with this session at its terminal for now." });
    expect(await openSessionChat(flow, LISTED, offlineLine)).toEqual({ chatId: null, line: OFFLINE });
    expect(bodies()).toEqual(['{"session":"7e8f9a0b-1794020000"}', '{"session":"ffffffff-1790000000"}', '{"session":"7e8f9a0b-1794020000"}']);
  });
});

describe("DialogAppContractTests.swift", () => {
  it("aChatsTitleBeforeItLoadsIsNeverItsId", () => {
    expect(titleBeforeLoading(true)).toBe("Positron item");
    expect(titleBeforeLoading(false)).toBe("Chat");
    expect(titleBeforeLoading(false)).toBe(kindSpoken("chat"));
  });
});

describe("the chat of any session: this client's own", () => {
  // The pre-flight's D11: what a call came to is read by the flow, and each reading has its line here.
  it("aChatThatExistsAlreadyOpensAsOneMadeNow", async () => {
    f.on("POST", CHATS, { status: 200, json: { chat_id: "chat:7e8f9a0b-1794020000", created: false } });
    expect(await openSessionChat(flow, LISTED, offlineLine)).toEqual({ chatId: "chat:7e8f9a0b-1794020000", line: null });
  });

  it("anAnswerThatCannotBeReadIsNoAnswerAndNamesNoChat", async () => {
    f.on("POST", CHATS, inTurn({ status: 200, json: { created: true } }, { status: 502, text: "<html><body>502 Bad Gateway</body></html>" }));
    // A 2xx that is no answer of C3.4's, and a proxy's page for a gateway it could not reach.
    expect(await openSessionChat(flow, LISTED, offlineLine)).toEqual({ chatId: null, line: OFFLINE });
    expect(await openSessionChat(flow, LISTED, offlineLine)).toEqual({ chatId: null, line: OFFLINE });
    expect(bodies()).toHaveLength(2);
  });

  it("aSessionIdOutOfFormIsNeverSent", async () => {
    expect(await openSessionChat(flow, "ares pipeline", offlineLine)).toEqual({ chatId: null, line: "Answer at the terminal." });
    expect(f.requests).toEqual([]);
  });

  it("aPairingThatHasEndedOpensNoChat", async () => {
    flow.close();
    expect(await openSessionChat(flow, LISTED, offlineLine)).toEqual({ chatId: null, line: "This device was revoked." });
    expect(f.requests).toEqual([]);
  });
});

// The session keeps one model of a chat while a screen holds it or a hold of
// a message it sent is pending (test/core/app/session.test.ts). A pane, a
// detail or a topic pushed over a chat stands in the chat's place, so the
// chat's own screen goes: the item's screen has told the session that the
// chat is covered (`coverChat`), and the model stays, with all it holds,
// until the cover ends (John's J59 of 2026-11-24: the half-typed words of a
// Positron chat are kept in memory while the side screen stands; and his
// J66 of 2026-11-25: through a hide of the page too, as a Positron chat's on
// screen are; lost at a reload or after ten idle minutes). The first test
// holds what a cover is to the session, said and ended at any moment; the
// second holds the cover as the screens say it, for as long as the chat is
// in front; the third holds what a purge takes of a covered chat.
describe("a chat under a side screen: this client's own (W7, Task 20)", () => {
  // archive-migrate's chat, the sample chat-handover, and ingest-worker-3's, stream-basic's item 8.
  const ARCHIVE = "chat:e6f7a8b9-1794060000", TALK = "chat:48d63b54-1793914207";
  const HALF = "half a thought about lane seven";
  const messagesOf = (id: string): string => "/v1/chats/" + id + "/messages";
  const view = (of: ChatModel): ChatView => of.view.get();
  // How often hera was asked for the chat's messages.
  const readsOf = (b: Bench, id: string): number => sentTo(b.f, "GET", messagesOf(id)).length;
  // The chat `id` as the session holds it.
  const held = (b: Bench, id: string): Item => {
    const found = b.session.stored(id);
    if (found === null) throw new Error("the session holds no chat " + id);
    return found;
  };

  // A session that holds archive-migrate's chat as a Positron chat and
  // stream-basic's items, the page visible and hera heard; and the Positron
  // chat's model, taken as a screen takes it and read, with half a message
  // typed into its composer.
  async function withAHalfTypedPositronChat(): Promise<{ b: Bench; model: ChatModel }> {
    const b = await bench();
    await live(b);
    const archive = item("chat-handover", { positron: true, seq: 1013 });
    b.f.on("GET", wholeOf(ARCHIVE), { status: 200, json: { item: archive } });
    b.f.on("GET", messagesOf(ARCHIVE), { status: 200, json: { messages: rawMessagesOf(ARCHIVE), more: false } });
    b.f.on("GET", messagesOf(TALK), { status: 200, json: { messages: rawMessagesOf(TALK), more: false } });
    await b.session.changed(page([...STREAM, withheldForm(archive)]));
    const model = b.session.openChat(held(b, ARCHIVE));
    await model.load();
    model.typed(HALF);
    expect([view(model).positron, view(model).listed, view(model).draft, readsOf(b, ARCHIVE)]).toEqual([true, true, HALF, 1]);
    return { b, model };
  }

  // Review Focus 2.
  it("aChatUnderASideScreenKeepsItsModelAndItsTypedWords", async () => {
    const { b, model } = await withAHalfTypedPositronChat();
    const listed = view(model).entries;
    expect(listed.length).toBeGreaterThan(0);
    // A side screen is pushed over the chat: the session was told of the cover before the chat's own screen goes.
    b.session.coverChat(ARCHIVE, true);
    b.session.closeChat(ARCHIVE);
    expect(b.session.chatModel(ARCHIVE)).toBe(model);
    // A release: each change of the stream lets go of the models that nothing holds. This one is held by its cover.
    await b.session.changed(change());
    await settle();
    expect([b.session.chatModel(ARCHIVE) === model, view(model).draft, view(model).listed, view(model).entries === listed]).toEqual([true, HALF, true, true]);
    // The side screen goes: the chat's screen takes the model again. A cover that ends after that takes nothing from the model.
    expect(b.session.openChat(held(b, ARCHIVE))).toBe(model);
    b.session.coverChat(ARCHIVE, false);
    expect([b.session.chatModel(ARCHIVE) === model, view(model).draft, view(model).listed, view(model).entries === listed]).toEqual([true, HALF, true, true]);
    // Nothing of the cover asked hera for the messages a second time, and no store took a word.
    expect(readsOf(b, ARCHIVE)).toBe(1);
    await settle();
    expect(await recordsOf(b.db, "drafts")).toEqual([]);

    // A cover that ends with no screen on the chat, as when the item's screen goes under the side screen: the model goes then. So the
    // screens end no cover as a side screen goes, where the chat's screen may not have taken the model yet (the next test).
    b.session.coverChat(ARCHIVE, true);
    b.session.closeChat(ARCHIVE);
    expect(b.session.chatModel(ARCHIVE)).toBe(model);
    b.session.coverChat(ARCHIVE, false);
    expect([b.session.chatModel(ARCHIVE), view(model).draft, view(model).listed]).toEqual([null, "", false]);
    // And with no cover a screen's close lets the model go at once, as it did before: the cover of another chat keeps none of this one.
    const again = b.session.openChat(held(b, ARCHIVE));
    again.typed(HALF);
    b.session.coverChat(TALK, true);
    b.session.closeChat(ARCHIVE);
    expect([b.session.chatModel(ARCHIVE), view(again).draft]).toEqual([null, ""]);

    // A personal chat is kept under a side screen in the same way, its messages listed and nothing read again.
    const talk = b.session.openChat(sample(TALK));
    await talk.load();
    talk.typed("a personal half thought");
    b.session.closeChat(TALK);
    await b.session.changed(change());
    expect([b.session.chatModel(TALK) === talk, view(talk).draft, view(talk).listed, readsOf(b, TALK)]).toEqual([true, "a personal half thought", true, 1]);
    b.session.coverChat(TALK, false);
    expect(b.session.chatModel(TALK)).toBeNull();
    // A session that has closed keeps nothing covered.
    await b.session.close();
    b.session.coverChat(ARCHIVE, true);
    expect(b.session.chatModel(ARCHIVE)).toBeNull();
  });

  // Review Focus 2, as the screens say it since Task 20's first review. The
  // item's screen says that a chat is covered for as long as it has the chat
  // in front at all, under the chat's own screen as under a side screen, and
  // says nothing as a side screen comes or goes: the chat's screen gives its
  // model back and takes it again under a cover that stands throughout. So
  // nothing rests on which of two screens' effects runs first when the side
  // screen goes, where a cover that ended there let the model go, with John's
  // half-typed words, if its end came before the chat's screen had taken the
  // model. The cover ends when the pass leaves the chat or the item's screen
  // goes, and in either order with the chat's screen's own going the model
  // goes then.
  it("aChatCoveredForAsLongAsItIsInFrontIsKeptWhicheverScreenSpeaksFirst", async () => {
    const { b, model } = await withAHalfTypedPositronChat();
    const listed = view(model).entries;
    const kept = (): unknown[] => [b.session.chatModel(ARCHIVE) === model, view(model).draft, view(model).listed, view(model).entries === listed];
    // The chat is in front, under its own screen: the item's screen has said so.
    b.session.coverChat(ARCHIVE, true);
    // A side screen comes, and the chat's screen goes; a release; the side screen goes, and the chat's screen takes the model, at whatever moment
    // it does: no word of the cover is said meanwhile, and a release before the chat's screen has taken the model lets nothing go.
    b.session.closeChat(ARCHIVE);
    await b.session.changed(change());
    expect(kept()).toEqual([true, HALF, true, true]);
    await b.session.changed(change());
    expect(b.session.openChat(held(b, ARCHIVE))).toBe(model);
    await b.session.changed(change());
    await settle();
    expect(kept()).toEqual([true, HALF, true, true]);
    expect(readsOf(b, ARCHIVE)).toBe(1);
    expect(await recordsOf(b.db, "drafts")).toEqual([]);
    // The pass leaves the chat: the chat's screen goes, and then the cover ends. The model goes with it.
    b.session.closeChat(ARCHIVE);
    expect(kept()).toEqual([true, HALF, true, true]);
    b.session.coverChat(ARCHIVE, false);
    expect([b.session.chatModel(ARCHIVE), view(model).draft, view(model).listed]).toEqual([null, "", false]);

    // The other order at each end. The cover is said before the chat's screen has taken a model: it keeps none by itself, and the screen is given one anew.
    b.session.coverChat(ARCHIVE, true);
    expect(b.session.chatModel(ARCHIVE)).toBeNull();
    const again = b.session.openChat(held(b, ARCHIVE));
    await again.load();
    again.typed(HALF);
    expect([again === model, view(again).draft, view(again).listed, readsOf(b, ARCHIVE)]).toEqual([false, HALF, true, 2]);
    // The item's screen goes with the chat on it, and its cover ends first: the chat's screen still holds the model, which goes when that screen does.
    b.session.coverChat(ARCHIVE, false);
    expect([b.session.chatModel(ARCHIVE) === again, view(again).draft, view(again).listed]).toEqual([true, HALF, true]);
    b.session.closeChat(ARCHIVE);
    expect([b.session.chatModel(ARCHIVE), view(again).draft]).toEqual([null, ""]);

    // A chat that is covered and on its own screen keeps John's half-typed words through a purge (J40): the purge takes the model of a chat that
    // no screen holds, and the cover alone makes no chat such a one.
    const p = await withAHalfTypedPositronChat();
    p.b.session.coverChat(ARCHIVE, true);
    p.b.session.setVisible(false);
    expect([p.b.session.chatModel(ARCHIVE) === p.model, view(p.model).draft, view(p.model).listed]).toEqual([true, HALF, false]);
    await settle();
    expect(await recordsOf(p.b.db, "drafts")).toEqual([]);
  });

  // J66 (John, 2026-11-25; W7's fix wave, Task 52), which turns the rule
  // Task 20 built for a hide: a Positron chat under a side screen keeps its
  // model, and John's half-typed words with it, through a hidden page, by
  // the rule of a Positron chat on screen (J40). What hera served of the
  // chat goes there, as from a chat's own screen, no page of its messages
  // is read while no screen holds it, and the screen that takes the model
  // when the side screen goes reads the chat anew, under the words John
  // left in its composer. No store holds the words at any time. Ten idle
  // minutes ended it, as J66's own record had it, until J208 (John's choice
  // of 2026-12-09, "Never drop it while visible"): no time without input
  // purges a page on screen now, so the covered chat keeps its model, what
  // hera served of it and his words through ten idle minutes too.
  it("aCoveredPositronChatKeepsItsWordsThroughAHideAndThroughTenIdleMinutes", async () => {
    const { b, model } = await withAHalfTypedPositronChat();
    const clean = { route: "stream", overRoot: false, sheetOpen: false } as const;
    b.session.coverChat(ARCHIVE, true);
    b.session.closeChat(ARCHIVE);
    expect([b.session.chatModel(ARCHIVE) === model, view(model).draft]).toEqual([true, HALF]);
    // The page is hidden: the model is kept, with the words; of what hera served it holds nothing.
    b.session.setVisible(false);
    expect([b.session.chatModel(ARCHIVE) === model, view(model).draft, view(model).listed, view(model).entries]).toEqual([true, HALF, false, []]);
    // A tab that holds such words does not reload by itself, and John's Reload asks first (J52).
    expect([(await b.session.loses(clean)).composerHasText, b.session.positronDraftHeld(), b.session.reloadDrops()]).toEqual([true, true, "positronDraft"]);
    // Shown again under the side screen: the model is the same, and no page is read of a chat that no screen holds.
    b.session.setVisible(true);
    await settle();
    expect([b.session.chatModel(ARCHIVE) === model, view(model).draft, view(model).listed, readsOf(b, ARCHIVE)]).toEqual([true, HALF, false, 1]);
    // The side screen goes: the chat's screen takes that model and reads the chat anew, and its composer holds the words, under no line.
    const again = b.session.openChat(held(b, ARCHIVE));
    await again.load();
    expect([again === model, view(again).draft, view(again).line, view(again).listed, b.session.flow.takeTextsBack(ARCHIVE)]).toEqual([true, HALF, null, true, []]);
    expect([b.session.chatModel(ARCHIVE) === again, readsOf(b, ARCHIVE)]).toEqual([true, 2]);
    await settle();
    expect(await recordsOf(b.db, "drafts")).toEqual([]);
    // The cover ends with the chat's screen gone, as when the pass leaves the chat: the model goes then, and the words with it, as before.
    b.session.closeChat(ARCHIVE);
    b.session.coverChat(ARCHIVE, false);
    expect([b.session.chatModel(ARCHIVE), view(model).draft, b.session.positronDraftHeld()]).toEqual([null, "", false]);

    // The page's own purge, as at a page put away or frozen (main.tsx), is a hide's: the covered chat keeps its model and the words.
    const away = await withAHalfTypedPositronChat();
    away.b.session.coverChat(ARCHIVE, true);
    away.b.session.closeChat(ARCHIVE);
    away.b.session.purge();
    expect([away.b.session.chatModel(ARCHIVE) === away.model, view(away.model).draft, view(away.model).listed]).toEqual([true, HALF, false]);
    await settle();
    expect(await recordsOf(away.b.db, "drafts")).toEqual([]);

    // Ten idle minutes of a page on screen end nothing (J208): the model stands with his words and with what hera served, nothing is purged,
    // and the chat's screen takes that same model, its composer holding the words.
    const idle = await withAHalfTypedPositronChat();
    idle.b.session.coverChat(ARCHIVE, true);
    idle.b.session.closeChat(ARCHIVE);
    const purges = idle.b.session.purges.get();
    await idle.b.clock.advance(600_000);
    idle.b.session.tick(idle.b.clock.now());
    expect([idle.b.session.purges.get(), idle.b.session.shows.get(), idle.b.session.chatModel(ARCHIVE) === idle.model, view(idle.model).draft, view(idle.model).listed])
      .toEqual([purges, true, true, HALF, true]);
    idle.b.session.inputNoted();
    const same = idle.b.session.openChat(held(idle.b, ARCHIVE));
    expect([same === idle.model, view(same).draft, view(same).line]).toEqual([true, HALF, null]);
    // Ten minutes spent hidden are one purge, for a covered chat as for one on screen: a hidden page purges once, at its hide, and no time
    // without input after its return purges again.
    const both = await withAHalfTypedPositronChat();
    both.b.session.coverChat(ARCHIVE, true);
    both.b.session.closeChat(ARCHIVE);
    both.b.session.setVisible(false);
    await both.b.clock.advance(600_000);
    both.b.session.tick(both.b.clock.now());
    both.b.session.setVisible(true);
    both.b.session.tick(both.b.clock.now());
    expect([both.b.session.shows.get(), both.b.session.chatModel(ARCHIVE) === both.model, view(both.model).draft]).toEqual([true, true, HALF]);

    // A covered personal chat is left as it is by a purge: its words are in the store of drafts, and its model stays.
    const p = await withAHalfTypedPositronChat();
    const talk = p.b.session.openChat(sample(TALK));
    await talk.load();
    talk.typed("a personal half thought");
    p.b.session.coverChat(TALK, true);
    p.b.session.closeChat(TALK);
    p.b.session.setVisible(false);
    expect([p.b.session.chatModel(TALK) === talk, view(talk).draft, view(talk).listed]).toEqual([true, "a personal half thought", true]);
    // And the Positron chat of that session, which a screen still shows, keeps John's half-typed words (J40).
    expect([p.b.session.chatModel(ARCHIVE) === p.model, view(p.model).draft, view(p.model).listed]).toEqual([true, HALF, false]);
    await settle();
    expect(await recordsOf(p.b.db, "drafts")).toEqual(["a personal half thought"]);
  });
});
