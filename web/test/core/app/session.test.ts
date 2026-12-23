// One session for a pairing (the design, 7.3, 7.4, D14, P9 and section 8):
// the stream fed by the sync, the item read whole, the tag resolved, the
// swipes' log, the purge of Positron text, presence and the tick. Groups of
// tests, each named for where its tests come from.
//
// The first is the plan's own cases; the second this client's own, on what
// the session tells the flow, the stream and the time log; and the third the
// coordinator's rulings on the session. After them come the chats of a
// pairing (the chat plan's Task 13): that plan's own cases, then this
// client's own on what its pre-flight ruled; and Settings' rules as the
// session keeps them, with a change of the settings told to the browser's
// other tabs (W5's Task 13). After those, the groups named for four Swift
// files, on a session, but for seven of DialogAppContractTests.swift, which
// are on an app as a whole and say so.
//
// The session is handed each change as the engine would report it
// (net/sync.ts), built from the wire samples, and hera's answers to the
// session's own calls are scripted. A send in a chat takes the tap of a
// record that committed the model's entries (`tapOn`): what a message names
// is what the chat's list drew (the design, 7.7 point 2).
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7".
import { afterEach, describe, expect, it, vi } from "vitest";
import { ARRIVAL_MS } from "../../../src/core/app/arrival";
import { copyId } from "../../../src/core/app/copyId";
import type { InboxApp } from "../../../src/core/app/inboxApp";
import { cleanHistoryState, pageTitle } from "../../../src/core/app/routes";
import { linkLine } from "../../../src/core/app/session";
import type { InboxSession } from "../../../src/core/app/session";
import { DrawnList } from "../../../src/core/chat/drawn";
import type { ShownAtTap } from "../../../src/core/chat/drawn";
import { entryId } from "../../../src/core/chat/entries";
import type { ChatModel, ChatView } from "../../../src/core/chat/model";
import { answerBar } from "../../../src/core/item/answerBar";
import { ConditionSheet } from "../../../src/core/item/sheets";
import type { Strip } from "../../../src/core/item/strip";
import { hm } from "../../../src/core/lines";
import { historyScreen } from "../../../src/core/history/screen";
import { mergeDisplay } from "../../../src/core/positron/merge";
import { ROW_FETCH_PACE_MS } from "../../../src/core/positron/rowFetch";
import { DAY_MS, fullSwipeTripLine } from "../../../src/core/settings/rules";
import { SETTLE_MS } from "../../../src/core/settle";
import { Cache } from "../../../src/core/store/cache";
import { STORES, requested } from "../../../src/core/store/db";
import { DraftStore } from "../../../src/core/store/drafts";
import { OUTBOX_WINDOW_MS, Outbox } from "../../../src/core/store/outbox";
import { DEFAULT_SETTINGS } from "../../../src/core/store/settings";
import type { Settings } from "../../../src/core/store/settings";
import { navigationTitle, presentRow } from "../../../src/core/stream/row";
import { rowActions, rowKeyAnswer } from "../../../src/core/stream/rowActions";
import { decodeChatMessage } from "../../../src/core/wire/events";
import type { ChatMessage } from "../../../src/core/wire/events";
import { newUuid } from "../../../src/core/wire/ids";
import { withheldForm } from "../../../src/core/wire/item";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import type { JsonValue } from "../../../src/core/wire/json";
import { formatWireTime } from "../../../src/core/wire/time";
import { keyId, makeApp, pairedAs, setUp as appBench } from "../../support/app";
import type { AppBench } from "../../support/app";
import { messagesOf, rawMessagesOf, tapOf } from "../../support/chat";
import { TestClock, settle } from "../../support/clock";
import { GENERATOR_B64URL, T0, scalarOneKey } from "../../support/keys";
import { fixture } from "../../support/node";
import { item, itemEvent, refusal, sseOf, syncPage } from "../../support/pages";
import { A_WRITE_ID } from "../../support/scriptedFetch";
import type { Answer as Scripted } from "../../support/scriptedFetch";
import { BATCH, CONNECTION, COUNTS, DEVICE, H, H2, HEALTH, ITEMS, MENU, NOTICE, NO_CACHE, PERMISSION, POLL, POLL_READ, POLL_TAG, POSITRON, PRESENCE,
  RECORDED, STEWARD, STEWARD_TAG, STQ, STREAM, accepted, answerOf, answerOfDevice, bench, bodiesTo, bodyOf, cancelled, change, deletes, displayed,
  fetchedPositron, following, frame, gate, generation, hold, holdOf, live, logged, page, queued, readOf, recordsOf, refuses, sample, sending, sentTo,
  show, until, wholeOf } from "../../support/session";
import type { Bench } from "../../support/session";

// Keeps an answer `key` to `to` in the outbox of `db`, given at `givenAtMs` by the path `path`, as an earlier visit left it.
function waiting(to: Item, givenAtMs: number, path: "swipe" | "screen" = "swipe"): (db: IDBDatabase) => Promise<void> {
  return (db) => new Outbox(db, DEVICE).enqueueAnswer(show(to), { key: "1", condition: null, path, answerId: newUuid(), givenAt: formatWireTime(givenAtMs), holdMs: 3000, tried: false });
}

// The chats the cases open: ingest-worker-3's, stream-basic's item 8;
// archive-migrate's, the sample chat-handover; and stream-basic's item 9, the
// prose page, which is a chat by its kind and none by its id.
const TALK = "chat:48d63b54-1793914207", ARCHIVE = "chat:e6f7a8b9-1794060000", PROSE_PAGE = "page:fedcba9876543210fedcba9876543210";
// John's held message of archive-migrate's chat, which offers Send again.
const JOHNS_HELD = "8e9f0a1b-2c3d-4e4f-9a5b-6c7d8e9f0a1b";
// The path of a chat's messages, read and sent, and of a Send again; the page hera answers a read with.
const chatOf = (id: string): string => "/v1/chats/" + id + "/messages";
const resendOf = (id: string, messageId: string): string => chatOf(id) + "/" + messageId + "/resend";
// The path of a chat's Done for now.
const doneOf = (id: string): string => "/v1/chats/" + id + "/done";
const chatPage = (messages: unknown[]): Scripted => ({ status: 200, json: { messages, more: false } });
// The discussion chat's messages that the Swift's fixture log carries, in the
// order a chat lists them (InboxAppContractTests.swift's `fixtureMessages`),
// and the page hera serves of them.
const FIXTURE_MESSAGES = ["m-995", "7d3e9c1a-5b2f-4e8d-9a6c-1f2e3d4c5b6a", "m-999"];
const fixturePage = (): Scripted => chatPage(rawMessagesOf(TALK).filter((one) => FIXTURE_MESSAGES.includes(String((one as { message_id: unknown }).message_id))));
// The agent's message m-2000 in the discussion chat, the first event after the fixture's head (the Swift's `archiveMigrated`).
const ARCHIVE_MIGRATED: ChatMessage = decodeChatMessage(parseJson('{"chat_id": "chat:48d63b54-1793914207", "message_id": "m-2000", "seq": 1013, "rev": 1, '
  + '"from": "agent", "via": null, "device_id": null, "at": "2026-11-07T22:30:00.000Z", "text": "Archive migrated.", "format": "plain", "ask": null, '
  + '"binding": "9a8b7c6d5e4f3a2b1c0d9e8f", "divider": null, "after_other_input": false, "delivery": null, "withheld": false}'));
// The Swift's note m-3000, a message of the chat `chatId` that the cases hand to no model of another chat.
const noteOf = (chatId: string): ChatMessage => ({ ...ARCHIVE_MIGRATED, chat_id: chatId, message_id: "m-3000", seq: 900, at: "2026-11-07T22:19:00.000Z",
  text: "Read it.", binding: null });

// The lines of a chat the cases name.
const NOT_SENT = "Not sent \u00B7 Send", QUEUED = "Queued: sends when hera answers", OFFLINE_SINCE = "Offline \u00B7 last synced 22:20";
const TO_WORKER = "Message to ingest-worker-3 \u00B7 Undo";

// What a chat's model shows, and the ids of what it lists.
const view = (of: ChatModel): ChatView => of.view.get();
const listed = (of: ChatModel): string[] => view(of).entries.map(entryId);

// The tap of a list that drew what `of` shows now: a record that committed
// the view's entries, and whether the chat was listed, and the value a tap
// takes of it; null for a chat that is not listed.
function tapOn(of: ChatModel): ShownAtTap | null {
  const drawn = new DrawnList(view(of).id);
  drawn.commit(view(of).entries, view(of).listed);
  return drawn.takeAtTap();
}

// The session's model of `chat`, taken as a screen takes it, and loaded.
async function opened(b: Bench, chat: Item): Promise<ChatModel> {
  const model = b.session.openChat(chat);
  await model.load();
  return model;
}

// How often hera was asked for the chat's messages.
const readsOf = (b: Bench, id: string): number => sentTo(b.f, "GET", chatOf(id)).length;

// Writes `snapshot` to the pairing's cache as the event `seq` of the stream, as the engine does before it reports the change that brings it.
async function cached(b: Bench, seq: number, snapshot: Item): Promise<void> {
  await b.cache.applyEvent(seq, { item: snapshot }, await b.cache.stand());
}

// Every key of the store `name`; and every record of each of the nine stores, as JSON, by the store's name.
const keysOf = (db: IDBDatabase, name: string): Promise<IDBValidKey[]> => requested(db.transaction(name).objectStore(name).getAllKeys());
async function everyStore(b: Bench): Promise<Map<string, string>> {
  expect(STORES).toHaveLength(9);
  const kept = new Map<string, string>();
  for (const name of STORES) kept.set(name, JSON.stringify(await recordsOf(b.db, name)));
  return kept;
}

// Keeps the message `text` to `chat` in the outbox of `db`, given at `givenAtMs` under a tap that named no message, as an earlier visit left it.
function waitingMessage(chat: Item, text: string, givenAtMs: number): (db: IDBDatabase) => Promise<void> {
  return (db) => new Outbox(db, DEVICE).enqueueMessage(chat, { messageId: newUuid(), text, givenAt: formatWireTime(givenAtMs), holdMs: 3000, tap: tapOf([]), tried: false });
}

// A spy a failed case left on a store's prototype is taken off before the next case.
afterEach(() => {
  vi.restoreAllMocks();
});

describe("one session for a pairing: the plan's own cases", () => {
  // Review Focus 4.
  it("noStoreHoldsPositronTextAfterEveryFlowOfThisPlan", async () => {
    const b = await bench();
    await live(b);
    await b.session.changed(page([sample(POLL), sample(POSITRON)]));
    const rowCopy = fetchedPositron(), whole = fetchedPositron("SHARD CONTEXT WORDS");
    b.f.on("GET", ITEMS, { status: 200, json: { items: [rowCopy] } });
    b.f.on("GET", wholeOf(POSITRON), { status: 200, json: { item: whole } });

    // The row comes on screen, and the next tick fetches its text.
    b.session.rowAppeared(POSITRON);
    b.session.tick(b.clock.now());
    await settle();
    expect(sentTo(b.f, "GET", ITEMS).map((request) => request.query)).toEqual(["ids=" + POSITRON]);
    expect(b.session.rowCopies.get().get(POSITRON)).toMatchObject({ withheld: false, ask: "Retry the shard on gpu-7?", asker: { title: "pos-train" } });
    // John opens it: the item whole, the opened mark, and the time log's opening and close.
    const read = await b.session.whole(POSITRON);
    expect(read).toMatchObject({ live: true, item: { withheld: false, context: "SHARD CONTEXT WORDS", options: [{ label: "Retry" }, { label: "Skip" }] } });
    const fetched = read.item!;
    await b.session.markOpened(POSITRON);
    b.session.timing.opened(fetched);
    await b.session.timing.closed(POSITRON, "left", null, null);

    // The flows the review found missing (M31; the parity pass's Task 30). Each is made on a Positron item of its own,
    // the fetched poll under another id, so that no flow stands in another's way, and each has a word of the item's
    // text in what hera served, in what the device composed of it or in what John typed.
    const other = (letter: string, over: Partial<Item> = {}): Item => ({ ...fetched, id: "qna:" + letter.repeat(12), tag: letter.repeat(16), ...over });
    const routine = { ...fetched.risk, level: "routine" as const };
    const chatVia = (via: "router-chat" | "no-then-chat"): Item["escapes"] => ({ ...fetched.escapes, chat: { enabled: true, via, reason: null } });
    const taken = (holdId: string, op: string, target: string): ((request: { body: Uint8Array | null }) => Scripted) =>
      (request) => accepted(holdId, op, target, { message_id: (JSON.parse(new TextDecoder().decode(request.body ?? new Uint8Array())) as { message_id?: unknown }).message_id ?? null,
        chat_id: "chat:9b8a7c6d-1794005000" });
    // A Positron snapshot written through a real Cache write, as a gateway that did not withhold would send it: the
    // cache keeps it withheld, and the session likewise.
    const unwithheld = { ...fetched, seq: fetched.seq + 1, rev: fetched.rev + 1 };
    await cached(b, unwithheld.seq, unwithheld);
    await b.session.changed(frame(unwithheld));
    expect(await b.cache.item(POSITRON)).toMatchObject({ withheld: true, ask: null, options: null, context: null, asker: { title: null } });
    expect(b.session.stored(POSITRON)).toMatchObject({ withheld: true, ask: null, options: null });
    // A swipe, held by hera: the strip names the item by its title, in memory, and the time log takes the answer.
    const swiped = other("a", { risk: routine });
    b.f.on("POST", answerOf(swiped.id), accepted(H, "answer", swiped.id));
    expect(await b.session.swipeAnswer(show(swiped), "1", true)).toEqual({ type: "held", holdId: H });
    expect(b.session.flow.strip.get()?.text).toContain("pos-train");
    // Mark read, held likewise.
    const marked = other("b");
    b.f.on("POST", readOf(marked.id), accepted(H2, "read", marked.id));
    expect(await b.session.flow.write({ type: "read" }, show(marked))).toEqual({ type: "held", holdId: H2 });
    expect(b.session.flow.strip.get()?.text).toBe("Marked read \u00B7 pos-train \u00B7 Undo");
    // A live answer whose call gets no answer: a Positron item's never waits in the outbox.
    const lost = other("c", { risk: routine });
    b.f.on("POST", answerOf(lost.id), { fail: true });
    expect(await b.session.flow.answer(show(lost), "2", null, "screen")).toMatchObject({ type: "uncertain" });
    // A held Chat: lost once, which keeps its message id in memory, then held.
    const chatted = other("d", { escapes: chatVia("router-chat") });
    const chats: (Scripted | ((request: { body: Uint8Array | null }) => Scripted))[] = [{ fail: true }, taken("7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c0d", "chat", chatted.id)];
    b.f.on("POST", "/v1/items/" + chatted.id + "/chat", (request) => {
      const next = chats.shift() ?? { fail: true };
      return typeof next === "function" ? next(request) : next;
    });
    expect((await b.session.flow.heldChat(show(chatted), null, false)).result).toEqual({ type: "refused", line: NOT_SENT });
    expect(await b.session.flow.heldChat(show(chatted), null, false)).toMatchObject({ result: { type: "held" }, chatId: "chat:9b8a7c6d-1794005000" });
    // A No, then chat with its text: lost, the text stays in its sheet; held and undone, it is put back there. In memory both times.
    const refusing = other("e", { escapes: chatVia("no-then-chat") });
    const SAID = "No: Skip gpu-7 and Retry the SHARD on gpu-3";
    const HELD = "8b9c0d1e-2f3a-4b4c-9d5e-6f7a8b9c0d1e";
    const noThenChats: (Scripted | ((request: { body: Uint8Array | null }) => Scripted))[] = [{ fail: true }, taken(HELD, "chat", refusing.id)];
    b.f.on("POST", "/v1/items/" + refusing.id + "/chat", (request) => {
      const next = noThenChats.shift() ?? { fail: true };
      return typeof next === "function" ? next(request) : next;
    });
    b.f.on("DELETE", holdOf(HELD), cancelled(HELD, "chat", refusing.id));
    b.session.flow.keepTyping(SAID, refusing, "noThenChat");
    expect((await b.session.flow.heldChat(show(refusing), SAID, false)).result).toEqual({ type: "refused", line: NOT_SENT });
    expect(b.session.flow.sheetDraft(refusing, "noThenChat")).toMatchObject({ text: SAID, positron: true });
    expect((await b.session.flow.heldChat(show(refusing), SAID, false)).result).toEqual({ type: "held", holdId: HELD });
    expect(await b.session.flow.undo()).toEqual({ type: "undone" });
    await b.session.changed(change({ holds: [hold(HELD, "chat", refusing.id, "cancelled")] }));
    expect(b.session.flow.sheetDraft(refusing, "noThenChat")).toMatchObject({ text: SAID, positron: true });
    // A link's tag that names a Positron item the page does not hold, which hera serves with its text: kept withheld.
    const linked = other("f");
    b.f.on("GET", ITEMS, (request) => (request.query === "tag=" + linked.tag ? { status: 200, json: { item: linked } } : { status: 200, json: { items: [rowCopy] } }));
    expect(await b.session.resolveTag(linked.tag)).toEqual({ type: "item", id: linked.id, tag: linked.tag });
    expect(b.session.stored(linked.id)).toMatchObject({ withheld: true, ask: null, options: null, asker: { title: null } });
    // A condition typed on a Positron steward's question, with a letter: the kept letters write nothing of it.
    const asked = new ConditionSheet(b.session.flow, () => show(item("steward-nix-ready", { positron: true })), b.session.letters);
    asked.choose("A"); asked.type("Skip gpu-7 until the SHARD is warm");
    expect(b.session.letters.of(STEWARD)).toMatchObject({ letter: "A", text: "Skip gpu-7 until the SHARD is warm", positron: true });
    await settle();

    // Offline: an answer refused, a Reply typed, kept and refused, and a personal item's answer queued.
    b.session.connectionChanged("backoff", CONNECTION);
    expect(await b.session.flow.answer(show(fetched), "1", null, "screen")).toEqual({ type: "refused", line: "Offline: answer it when hera is reachable." });
    b.session.flow.keepTyping("Skip gpu-7 and retry the shard on gpu-3", fetched, "reply");
    expect(await b.session.flow.reply(show(fetched), "Skip gpu-7 and retry the shard on gpu-3")).toEqual({ type: "refused", line: "Not sent \u00B7 Send" });
    expect(b.session.flow.sheetDraft(fetched, "reply")).toMatchObject({ text: "Skip gpu-7 and retry the shard on gpu-3", positron: true });
    expect(await b.session.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    await settle();

    // Every record of every one of the nine stores, as JSON: the stores hold what the flows left, and no word of the Positron item.
    expect(STORES).toHaveLength(9);
    const kept = new Map<string, string>();
    for (const name of STORES) kept.set(name, JSON.stringify(await recordsOf(b.db, name)));
    for (const [name, text] of kept) for (const word of ["pos-train", "Retry", "Skip", "gpu-7", "SHARD"]) expect(text, name + " holds " + word).not.toContain(word);
    expect(JSON.parse(kept.get("marks")!)).toEqual([{ at: T0 }]);
    expect(JSON.parse(kept.get("timing")!)).toMatchObject([{ item_id: POSITRON, kind: "poll", risk: "protected", outcome: "left" },
      { item_id: "qna:aaaaaaaaaaaa", kind: "poll", risk: "routine", outcome: "answered", key: "1", path: "swipe", full_swipe: true }]);
    // The cache holds the one snapshot that was written through it, withheld.
    expect(JSON.parse(kept.get("cache")!)).toEqual(expect.arrayContaining([expect.objectContaining({ id: POSITRON, positron: true, withheld: true, ask: null })]));
    expect(JSON.parse(kept.get("outbox")!)).toMatchObject([{ kind: "answer", target: POLL, key: "1", title: "ares-pipeline" }]);
    expect(JSON.parse(kept.get("drafts")!)).toEqual([]);

    // The purge: the rows' copies, the whole copy and the Positron draft go.
    const purges = b.session.purges.get();
    b.session.purge();
    expect(b.session.purges.get()).toBe(purges + 1);
    expect(b.session.rowCopies.get().size).toBe(0);
    expect(b.session.flow.sheetDraft(fetched, "reply")).toBeNull();
    // The purge takes what memory held of the new flows too, and writes none of it anywhere.
    expect([b.session.flow.sheetDraft(refusing, "noThenChat"), b.session.letters.of(STEWARD), b.session.flow.strip.get()?.text.includes("pos-train") ?? false])
      .toEqual([null, null, false]);
    await settle();
    for (const [name, text] of await everyStore(b)) for (const word of ["pos-train", "Retry", "Skip", "gpu-7", "SHARD"]) expect(text, name + " holds " + word).not.toContain(word);
    // The text cache counts 0: a page that is hidden stores nothing, and what a read gives it is the cache's copy.
    b.session.setVisible(false);
    expect((await b.session.whole(POSITRON)).item).toBeNull();
  });

  // The fix wave's ruling R4 (the review's S9; the design, 7.3 and P9): the
  // store `drafts` never holds a Positron item's draft. A personal item's
  // sheet draft is mirrored to the store; the flow deletes it when the item
  // turns Positron only while it holds that draft in memory, which it does
  // not after a reload, in a tab opened since, or in another tab than the one
  // John typed in. So the session deletes the store's draft itself as it
  // takes a snapshot that turns the item Positron, whatever memory holds: in
  // a change, at the start, at a resync and where a link's tag opens the item.
  it("aStoredDraftLeavesTheStoreWhenItsItemTurnsPositronWhateverMemoryHolds", async () => {
    const WORDS = "Rename only the staging columns";
    // The poll as hera serves it once its session is Positron's: withheld, a `rev` on.
    const turned = (id: string): Item => withheldForm(sample(id, { positron: true, seq: sample(id).seq + 100, rev: sample(id).rev + 1 }));
    // A page where John typed a draft on each of the personal items `ids`, and left: the drafts are in the store.
    const typed = async (...ids: string[]): Promise<IDBDatabase> => {
      const a = await bench();
      await live(a);
      await a.session.changed(page(ids.map((id) => sample(id))));
      for (const id of ids) a.session.flow.keepTyping(WORDS, sample(id), "reply");
      await settle();
      expect(await recordsOf(a.db, "drafts")).toEqual(ids.map(() => WORDS));
      return a.db;
    };

    // In a change, after a reload: a second session over the same database, whose flow holds no draft.
    let db = await typed(POLL, MENU);
    let b = await bench({ db });
    await live(b);
    expect([[...b.session.flow.itemsToWatch], await recordsOf(db, "drafts")]).toEqual([[], [WORDS, WORDS]]);
    await b.session.changed(page([turned(POLL), sample(MENU)]));
    await settle();
    expect([b.session.stored(POLL)?.positron, b.session.stored(POLL)?.withheld, b.session.flow.sheetDraft(b.session.stored(POLL)!, "reply")]).toEqual([true, true, null]);
    // The Positron item's draft is gone; the personal item's stays, and is the sheet's.
    expect(await new DraftStore(db).get(POLL)).toBeNull();
    expect([await new DraftStore(db).get(MENU), await recordsOf(db, "drafts")]).toEqual([WORDS, [WORDS]]);
    // It is deleted as the item turns, not again at each later snapshot of the Positron item.
    const sets = vi.spyOn(DraftStore.prototype, "set");
    await b.session.changed(frame({ ...turned(POLL), seq: turned(POLL).seq + 1, rev: turned(POLL).rev + 1 }));
    await settle();
    expect(sets).not.toHaveBeenCalled();
    sets.mockRestore();

    // At the start, from a cache that already holds the item as a Positron one.
    db = await typed(POLL);
    b = await bench({ db, snapshot: { ...NO_CACHE, items: [turned(POLL)], syncedAt: T0 } });
    await settle();
    expect([b.session.stored(POLL)?.positron, await recordsOf(db, "drafts")]).toEqual([true, []]);

    // At a resync.
    db = await typed(POLL);
    b = await bench({ db });
    await live(b);
    await b.session.changed(change({ items: [POLL], snapshots: [turned(POLL)], resynced: true }));
    await settle();
    expect(await recordsOf(db, "drafts")).toEqual([]);

    // Where a link's tag opens the item, read from hera.
    db = await typed(POLL);
    b = await bench({ db });
    await live(b);
    b.f.on("GET", ITEMS, { status: 200, json: { item: turned(POLL) } });
    expect(await b.session.resolveTag(POLL_TAG)).toEqual({ type: "item", id: POLL, tag: POLL_TAG });
    await settle();
    expect(await recordsOf(db, "drafts")).toEqual([]);
  });

  // The review of 2026-12-14 (C1.6; CC-195): a resync's open items say
  // nothing of an item that left the stream while the page was away, so the
  // session keeps it marked as superseded, a personal item as far as it can
  // tell, with its draft in the store. The engine then asks hera of the
  // items whose words the stores hold (net/sync.ts), and reports the ones she
  // names as Positron's in a change of their withheld snapshots: the session
  // takes each as any snapshot that turns an item, holds it as the Positron
  // item it is from then on, and stores no word typed for it after.
  it("theChangeOfAResyncsSettlingTurnsAnItemTheResyncDidNotBring", async () => {
    const WORDS = "Rename only the staging columns";
    const b = await bench();
    await live(b);
    await b.session.changed(page([sample(POLL), sample(MENU)]));
    b.session.flow.keepTyping(WORDS, sample(POLL), "reply");
    await settle();
    expect(await recordsOf(b.db, "drafts")).toEqual([WORDS]);
    // The resync brings the menu alone: the poll is out of the stream, in a state hera has not said.
    await b.session.changed(change({ items: [MENU], snapshots: [sample(MENU)], resynced: true }));
    await settle();
    expect([b.session.stored(POLL)?.positron, b.session.stored(POLL)?.superseded, await recordsOf(b.db, "drafts")]).toEqual([false, true, [WORDS]]);
    // The settling's change: the poll as hera holds it now, a Positron item's, out of the stream, withheld.
    const turned = withheldForm(sample(POLL, { positron: true, stream: null, state: "resolved_elsewhere", seq: sample(POLL).seq + 100, rev: sample(POLL).rev + 1 }));
    await b.session.changed(frame(turned));
    await settle();
    expect([b.session.stored(POLL)?.positron, b.session.stored(POLL)?.withheld, b.session.stored(POLL)?.superseded, b.session.stored(POLL)?.stream])
      .toEqual([true, true, false, null]);
    expect(await recordsOf(b.db, "drafts")).toEqual([]);
    // What he types for it from here on is memory's alone.
    b.session.flow.keepTyping(WORDS + " and the views", b.session.stored(POLL)!, "reply");
    await settle();
    expect(await recordsOf(b.db, "drafts")).toEqual([]);
    for (const [name, text] of await everyStore(b)) expect(text, name).not.toContain("staging columns");
  });

  // Review Focus 2 (the parity pass's Task 30; the fix wave's parked `a
  // personal letter sheet's condition kept in the store drafts`): the
  // condition John types on a personal steward's question is written to the
  // store of drafts as he types, and stands in the sheet again after the
  // browser's own reload, which asks nothing. The letter is in no store: it
  // stands for the words it was chosen on, and after a reload he chooses
  // again.
  it("aPersonalConditionOutlivesAReloadAndALetterDoesNot", async () => {
    const CONDITION = "only on the staging lock";
    const steward = sample(STQ), work = item("steward-nix-ready", { positron: true });
    const a = await bench();
    await live(a);
    await a.session.changed(page([steward]));
    const typed = new ConditionSheet(a.session.flow, () => show(steward), a.session.letters);
    typed.choose("B"); typed.type(CONDITION);
    // A Positron item's letter and condition, typed in the same visit, are memory's alone.
    const works = new ConditionSheet(a.session.flow, () => show(work), a.session.letters);
    works.choose("A"); works.type("after the cache is warm");
    await settle();
    expect([await keysOf(a.db, "drafts"), await recordsOf(a.db, "drafts")]).toEqual([["condition:" + STQ], [CONDITION]]);
    expect([a.session.letters.of(STQ)?.letter, a.session.letters.of(work.id)?.text]).toEqual(["B", "after the cache is warm"]);
    for (const text of (await everyStore(a)).values()) expect(text).not.toContain("cache is warm");

    // The reload: the page's memory is gone, and a new session opens over the same database.
    const b = await bench({ db: a.db, snapshot: { ...NO_CACHE, items: [steward], syncedAt: T0 } });
    await live(b);
    expect([b.session.letters.of(STQ), b.session.letters.of(work.id), b.session.reloadDrops()]).toEqual([null, null, null]);
    const again = new ConditionSheet(b.session.flow, () => show(steward), b.session.letters);
    await settle();
    // The condition is back, and no letter.
    expect(again.state.get()).toEqual({ letter: null, text: CONDITION, line: null, sending: false, closed: false });
    // The Positron item's sheet opens on nothing.
    expect(new ConditionSheet(b.session.flow, () => show(work), b.session.letters).state.get()).toMatchObject({ letter: null, text: "" });
    // A reload loses nothing of a condition alone, so his Reload asks nothing; the tab still does not reload by itself over it.
    expect([b.session.reloadDrops(), (await b.session.loses({ route: "stream", overRoot: false, sheetOpen: false })).composerHasText]).toEqual([null, true]);
    // A letter chosen again is what a reload would lose, and his Reload asks for it.
    again.choose("A");
    expect(b.session.reloadDrops()).toBe("replyBegun");
    // Sent with the condition, the record leaves the store.
    b.f.on("POST", answerOf(STQ), accepted(H, "answer", STQ));
    await again.send();
    await settle();
    expect(bodiesTo(b.f, answerOf(STQ))).toMatchObject([{ choice: "A", condition: CONDITION, path: "screen" }]);
    expect([again.state.get().closed, await keysOf(b.db, "drafts"), b.session.reloadDrops()]).toEqual([true, [], null]);
  });

  // An item that turns Positron while its condition is kept: the record
  // leaves the store as the session takes the snapshot, the words are a
  // Positron item's from then on, which his Reload asks for in the Positron
  // draft's line and the purge takes, and nothing typed afterwards on the
  // sheet that stood open is stored.
  it("aConditionOfAnItemThatTurnsPositronLeavesTheStoreAndIsMemorysAlone", async () => {
    const CONDITION = "only on the staging lock";
    const steward = sample(STQ);
    const b = await bench();
    await live(b);
    await b.session.changed(page([steward]));
    const sheet = new ConditionSheet(b.session.flow, () => show(steward), b.session.letters);
    sheet.type(CONDITION);
    await settle();
    expect([await recordsOf(b.db, "drafts"), b.session.positronDraftHeld(), b.session.reloadDrops()]).toEqual([[CONDITION], false, null]);
    await b.session.changed(frame(withheldForm(sample(STQ, { positron: true, seq: steward.seq + 100, rev: steward.rev + 1 }))));
    await settle();
    expect([await keysOf(b.db, "drafts"), b.session.letters.of(STQ)?.text, b.session.positronDraftHeld(), b.session.reloadDrops()])
      .toEqual([[], CONDITION, true, "positronDraft"]);
    // The sheet stood open over the turn, on the personal version it opened on: what it is typed now is kept in memory alone.
    sheet.type(CONDITION + " at night");
    await settle();
    expect([await keysOf(b.db, "drafts"), b.session.letters.of(STQ)?.text]).toEqual([[], CONDITION + " at night"]);
    for (const text of (await everyStore(b)).values()) expect(text).not.toContain("staging lock");
    b.session.purge();
    expect([b.session.letters.of(STQ), b.session.reloadDrops()]).toEqual([null, null]);
  });

  // W7's Task 53 (Task 30's residue, left for the fix wave). A condition
  // typed into a letter sheet that is never sent, the question answered by
  // an option's button, in the pane or gone, stayed in the store of drafts
  // until the pairing's end: nothing pruned it when its item left. It goes
  // now as its item leaves the stream, and so the cache: by a snapshot that
  // says so, and at a resync that brings the stream without it. A snapshot
  // that keeps the item in the stream keeps the record. What memory holds
  // of the sheet stays for the session's life, as before: should the item
  // come back, at an Undo of the answer that took it, its sheet opens on
  // those words again.
  it("aStoredConditionWhoseSheetWasNeverSentGoesWhenItsItemLeavesTheStream", async () => {
    const CONDITION = "only on the staging lock";
    const steward = sample(STQ);
    const typedOn = async (): Promise<Bench> => {
      const b = await bench();
      await live(b);
      await b.session.changed(page([steward]));
      new ConditionSheet(b.session.flow, () => show(steward), b.session.letters).type(CONDITION);
      await settle();
      expect(await keysOf(b.db, "drafts")).toEqual(["condition:" + STQ]);
      return b;
    };
    // A later snapshot that keeps the question in the stream keeps the record.
    const b = await typedOn();
    await b.session.changed(frame(sample(STQ, { seq: steward.seq + 1, rev: steward.rev + 1 })));
    await settle();
    expect(await recordsOf(b.db, "drafts")).toEqual([CONDITION]);
    // Answered elsewhere, the question leaves the stream, and the record leaves the store.
    await b.session.changed(frame(sample(STQ, { seq: steward.seq + 2, rev: steward.rev + 2, state: "answered", stream: null })));
    await settle();
    expect([await keysOf(b.db, "drafts"), b.session.stored(STQ)?.stream, b.session.letters.of(STQ)?.text]).toEqual([[], null, CONDITION]);

    // At a resync that brings the stream without the question.
    const r = await typedOn();
    await r.session.changed(change({ items: [POLL], snapshots: [sample(POLL)], resynced: true }));
    await settle();
    expect([await keysOf(r.db, "drafts"), r.session.stream.orderedIds]).toEqual([[], [POLL]]);

    // After a reload, the question having left while no page was open: the session opens on the cache that still holds it, and the sync's snapshot takes it out.
    const a = await typedOn();
    const next = await bench({ db: a.db, snapshot: { ...NO_CACHE, items: [steward], syncedAt: T0 } });
    await live(next);
    expect(await recordsOf(next.db, "drafts")).toEqual([CONDITION]);
    await next.session.changed(frame(sample(STQ, { seq: steward.seq + 2, rev: steward.rev + 2, state: "answered", stream: null })));
    await settle();
    expect(await keysOf(next.db, "drafts")).toEqual([]);
  });

  // The parity pass's Task 30 (S9's residue): the write of an item's first
  // Positron snapshot takes its draft and its condition out of the store in
  // its own transaction (cache.test.ts). A record written under its id after
  // that write, by a window that had not yet heard of the turn, is taken out
  // at the next start of a session: the start asks the cache to sweep for
  // every item it holds as a Positron item, in one transaction, and waits
  // for it, so that the records are gone before the session reads anything.
  it("aDraftOfAnItemThatTurnedPositronIsGoneAtTheSessionsStart", async () => {
    const turned = (id: string): Item => withheldForm(sample(id, { positron: true, seq: sample(id).seq + 100, rev: sample(id).rev + 1 }));
    const a = await bench();
    // The cache holds the poll and the steward's question as Positron items, and clio's menu as a personal one.
    await a.cache.applyPage({ items: [turned(POLL), turned(STQ), sample(MENU)], next: 1200, counts: COUNTS, health: null, roster: [], syncedAt: T0 }, await a.cache.stand());
    // Written after it: a Reply's draft and a letter sheet's condition under each id.
    const store = new DraftStore(a.db);
    for (const id of [POLL, STQ, MENU]) {
      await store.set(id, "a reply to " + id, { positron: false });
      await store.setCondition(id, "a condition of " + id, { positron: false });
    }
    expect(await keysOf(a.db, "drafts")).toHaveLength(6);
    const sweeps = vi.spyOn(Cache.prototype, "sweepPositron");
    const b = await bench({ db: a.db, snapshot: await a.cache.read() });
    // The start waited for the sweep: nothing is settled here first.
    expect(sweeps).toHaveBeenCalledTimes(1);
    expect([await keysOf(b.db, "drafts"), await recordsOf(b.db, "drafts")]).toEqual([["condition:" + MENU, "draft:" + MENU], ["a condition of " + MENU, "a reply to " + MENU]]);
    // A sheet of the Positron question opens on nothing, and one of the personal item on its condition.
    await live(b);
    const positron = new ConditionSheet(b.session.flow, () => show(b.session.stored(STQ)!), b.session.letters);
    const personal = new ConditionSheet(b.session.flow, () => show(sample(MENU)), b.session.letters);
    await settle();
    expect([positron.state.get().text, personal.state.get().text]).toEqual(["", "a condition of " + MENU]);
  });

  // The outbox fixes' residue M26: an answer that waits in the outbox
  // carries its item's title, and the flow withholds it when a sync shows
  // the item as a Positron item (item/answerFlow.ts). Where the page closed
  // first, or another window's write made the item Positron's here, the
  // title stood in the store until this session's first sync. The start's
  // sweep rewrites it under the item's id, before the flow reads the outbox.
  it("aPositronItemsStoredTitleIsEmptiedAtTheSessionsStart", async () => {
    const turned = withheldForm(sample(POLL, { positron: true, seq: sample(POLL).seq + 100, rev: sample(POLL).rev + 1 }));
    const a = await bench();
    await a.cache.applyPage({ items: [turned, sample(MENU)], next: 1200, counts: COUNTS, health: null, roster: [], syncedAt: T0 }, await a.cache.stand());
    // Entered after that write by a window that still showed the personal poll, and an answer to the personal menu.
    await waiting(sample(POLL), T0)(a.db);
    await waiting(sample(MENU), T0)(a.db);
    expect((await recordsOf(a.db, "outbox")).map((record) => (record as { title: string }).title).sort()).toEqual(["ares-pipeline", "clio-research"]);
    const b = await bench({ db: a.db, snapshot: await a.cache.read() });
    expect((await recordsOf(b.db, "outbox")).map((record) => [(record as { target: string }).target, (record as { title: string }).title]).sort())
      .toEqual([[POLL, POLL], [MENU, "clio-research"]].sort());
    for (const [name, text] of await everyStore(b)) expect(text, name).not.toContain("ares-pipeline");
    // The answer waits as it was given, and the session lists it as queued.
    expect(queued(b)).toEqual(expect.arrayContaining([POLL, MENU]));
  });

  it("aTagThePageDoesNotHoldIsReadFromHera", async () => {
    const b = await bench();
    await live(b);
    // The cache holds c17-poll, which the session has not yet been told of.
    await b.cache.applyPage({ items: [sample(POLL)], next: 1001, counts: COUNTS, health: null, roster: [], syncedAt: T0 }, await b.cache.stand());
    expect(b.session.stored(POLL)).toBeNull();
    // What the session holds is said with no wait (`heldTag`: the item's screen is made of it before the browser paints); this tag it does not hold yet.
    expect([b.session.heldTag(POLL_TAG), b.session.heldTag("not a tag")]).toEqual([null, null]);
    expect(await b.session.resolveTag(POLL_TAG)).toEqual({ type: "item", id: POLL, tag: POLL_TAG });
    // And now the session does, and the cache is not read again.
    expect(b.session.stored(POLL)?.id).toBe(POLL);
    expect(b.session.heldTag(POLL_TAG)).toEqual({ type: "item", id: POLL, tag: POLL_TAG });
    await b.cache.empty();
    expect(await b.session.resolveTag(POLL_TAG)).toEqual({ type: "item", id: POLL, tag: POLL_TAG });
    expect(b.f.requests).toEqual([]);

    const steward = item("c17-steward", { context: null });
    b.f.on("GET", ITEMS, (request) => (request.query === "tag=" + STEWARD_TAG ? { status: 200, json: { item: steward } }
      : { status: 404, json: refusal("unknown_tag", "No item for that link.") }));
    expect(await b.session.resolveTag(STEWARD_TAG)).toEqual({ type: "item", id: STEWARD, tag: STEWARD_TAG });
    expect(b.session.stored(STEWARD)).toEqual(steward);
    expect(await b.session.resolveTag("ffffffffffffffff")).toEqual({ type: "noItem" });
    expect(sentTo(b.f, "GET", ITEMS).map((request) => request.query)).toEqual(["tag=" + STEWARD_TAG, "tag=ffffffffffffffff"]);
    // hera answers a tag with an item that carries another tag: the link opens no item, and that item is not kept (D14).
    const other = item("notice-stall", { context: null });
    b.f.on("GET", ITEMS, { status: 200, json: { item: other } });
    expect(other.tag).not.toBe("dddddddddddddddd");
    expect(await b.session.resolveTag("dddddddddddddddd"), "another tag's item").toEqual({ type: "offline" });
    expect([b.session.stored(other.id), b.session.stored(STEWARD)?.id]).toEqual([null, STEWARD]);
    expect(sentTo(b.f, "GET", ITEMS).at(-1)?.query).toBe("tag=dddddddddddddddd");
    b.f.on("GET", ITEMS, { fail: true });
    expect(await b.session.resolveTag("eeeeeeeeeeeeeeee")).toEqual({ type: "offline" });
    // A tag out of form names no item, and nothing is asked.
    const asked = b.f.requests.length;
    expect(await b.session.resolveTag("Shall I pin?")).toEqual({ type: "noItem" });
    expect(b.f.requests).toHaveLength(asked);
  });

  // Review Focus 4.
  it("thePositronScreenIsTitledPositronItemAndItsStateHoldsItsIdAlone", () => {
    const fetched = fetchedPositron("SHARD CONTEXT WORDS");
    expect(pageTitle(9, true)).toBe("(9) Positron item");                                 // the count before it since J224, and no word of the item
    expect(navigationTitle(fetched)).toBe("Positron item");                              // its text fetched or not
    expect(navigationTitle(sample(POSITRON))).toBe("Positron item");
    expect(cleanHistoryState({ v: 1, item_id: "qna:7d0e4b1c9a2f", title: "pos-train", ask: "Retry the shard on gpu-7?" })).toEqual({ v: 1, item_id: "qna:7d0e4b1c9a2f" });
  });

  it("aRowResolvedElsewhereKeepsItsReasonForTheScreen", async () => {
    const b = await bench();
    await live(b);
    await b.session.changed(page([sample(POLL)]));
    const read = generation(b);
    expect(displayed(b)).toEqual([POLL]);
    await b.session.changed(frame(sample(POLL, { seq: 1013, rev: 2, state: "answered", stream: null,
      reason: { code: "answered_pane", text: "Answered in the pane: 2", at: "2026-11-07T22:20:09.000Z" } })));
    expect(displayed(b)).toEqual([]);
    expect([...b.session.stream.departedSince(read)]).toEqual([POLL]);
    expect(b.session.stored(POLL)!.reason!.text).toBe("Answered in the pane: 2");
  });

  // 7.4: a first open with an empty cache shows no rows until the first sync ends, and never the empty stream's line before it.
  it("theStreamIsNotUpdatedBeforeAFirstSyncEndsOnAnEmptyCache", async () => {
    const b = await bench();
    await live(b);
    expect([generation(b), b.session.synced.get()]).toEqual([0, false]);
    // The first page of a catch-up, short of hera's head.
    await b.session.changed(page([sample(POLL)], { serverTime: null }));
    expect([generation(b), displayed(b), b.session.synced.get()]).toEqual([0, [], false]);
    expect(b.session.stored(POLL)?.id).toBe(POLL);
    await b.session.changed(page([sample(STQ)]));
    expect([generation(b), displayed(b), b.session.synced.get()]).toEqual([1, [STQ, POLL], true]);   // the newest first (J82)
    // The title counts the two the Inbox lists (J126, John's word of 2026-12-03), where it read the gateway's counts, eleven and two on clio.
    expect(b.session.stream.view.get().title).toBe("Inbox 2");

    // A cache a sync has confirmed is shown at the start, with what it held.
    const kept = await bench({ snapshot: { cursor: 1001, items: [sample(POLL)], counts: COUNTS, health: HEALTH, roster: [], syncedAt: T0 - 60_000 } });
    expect([generation(kept), displayed(kept), kept.session.synced.get()]).toEqual([1, [POLL], true]);
  });

  // A snapshot older than the one held, as another tab's later event leaves it behind, takes no place (7.8).
  it("anOlderSnapshotNeverTakesTheNewerOnesPlace", async () => {
    const b = await following();
    await b.session.changed(frame(sample(POLL, { seq: 1020, rev: 3, stream: null, state: "answered" })));
    await b.session.changed(frame(sample(POLL, { seq: 1015, rev: 2 })));
    expect([b.session.stored(POLL)?.seq, displayed(b).includes(POLL)]).toEqual([1020, false]);
  });

  // The session keeps the newest snapshot of the last 200 items that left the stream.
  it("theLastTwoHundredItemsOutOfTheStreamKeepTheirSnapshots", async () => {
    const b = await following();
    const left = (n: number): Item => sample(POLL, { id: "qna:" + n.toString(16).padStart(12, "0"), tag: n.toString(16).padStart(16, "0"), seq: 2000 + n, stream: null, state: "answered" });
    for (let n = 1; n <= 201; n += 1) await b.session.changed(frame(left(n)));
    expect(b.session.stored(left(1).id)).toBeNull();
    expect(b.session.stored(left(2).id)?.seq).toBe(2002);
    expect(b.session.stored(left(201).id)?.seq).toBe(2201);
    // stream-basic's answered poll, out of the stream from the first, went before them.
    expect(b.session.stored("qna:e1e2e3e4e5e6")).toBeNull();
    expect(b.session.stored(POLL)?.stream).toBe("blocking");
  });

  // A snapshot is kept in its withheld form whatever hera sent (C1.6), as the cache keeps it.
  it("aPositronSnapshotIsKeptWithheldWhateverHeraSent", async () => {
    const b = await following();
    await b.session.changed(frame({ ...fetchedPositron("SHARD CONTEXT WORDS"), seq: 1013 }));
    expect(b.session.stored(POSITRON)).toMatchObject({ withheld: true, ask: null, context: null, options: null, asker: { title: null } });
  });

  it("aReadOfOneItemWaitsOutA429AndGivesNothingOnAnyOtherFailure", async () => {
    const b = await following();
    const answers: Scripted[] = [
      { status: 429, json: { error: { code: "rate_limited", reason: "Too many requests: wait 5 s.", args: {}, retry_after_s: 5 } } },
      { status: 200, json: { item: item("c17-poll") } },
    ];
    b.f.on("GET", wholeOf(POLL), () => answers.shift() ?? { fail: true });
    let read: { item: Item | null; live: boolean } | null = null;
    void b.session.whole(POLL).then((came) => {
      read = came;
    });
    await settle();
    // The caller still waits; a tick before the 5 s are over asks nothing.
    await b.clock.advance(4_000);
    b.session.tick(b.clock.now());
    await settle();
    expect([read, sentTo(b.f, "GET", wholeOf(POLL)).length]).toEqual([null, 1]);
    await b.clock.advance(1_000);
    b.session.tick(b.clock.now());
    await settle();
    expect(read).toMatchObject({ live: true, item: { id: POLL, context: item("c17-poll").context } });
    expect(sentTo(b.f, "GET", wholeOf(POLL))).toHaveLength(2);

    // The copy that landed serves the next asker with no read (the ruling R1; below): a purge ends it, and hera is asked again.
    b.session.purge();
    b.f.on("GET", wholeOf(POLL), { status: 404, json: refusal("unknown_item", "No such item.") });
    expect(await b.session.whole(POLL)).toEqual({ item: null, live: true });
    b.f.on("GET", wholeOf(POLL), { fail: true });
    expect(await b.session.whole(POLL)).toEqual({ item: null, live: false });
    // hera's answer for another item is none.
    b.f.on("GET", wholeOf(POLL), { status: 200, json: { item: item("c17-steward") } });
    expect(await b.session.whole(POLL)).toEqual({ item: null, live: false });
    // An id out of form is never asked for.
    const asked = b.f.requests.length;
    expect(await b.session.whole("Shall I pin?")).toEqual({ item: null, live: false });
    expect(b.f.requests).toHaveLength(asked);
  });

  it("theTagOfAnItemIsTheSessionsTheCachesOrHeras", async () => {
    const b = await following();
    expect(await b.session.tagOf(POLL)).toEqual({ tag: POLL_TAG, line: null });
    // An item the cache holds, which the session has not been told of.
    const cached = sample(POLL, { id: "qna:0a0b0c0d0e0f", tag: "0a0b0c0d0e0f0a0b" });
    await b.cache.applyPage({ items: [cached], next: 1001, counts: COUNTS, health: null, roster: [], syncedAt: T0 }, await b.cache.stand());
    expect(b.session.stored(cached.id)).toBeNull();
    expect(await b.session.tagOf(cached.id)).toEqual({ tag: "0a0b0c0d0e0f0a0b", line: null });
    expect(b.f.requests).toEqual([]);
    b.f.on("GET", wholeOf("qna:e1e2e3e4e5e7"), { status: 200, json: { item: item("answered", { id: "qna:e1e2e3e4e5e7", tag: "67c00ae649a44b05" }) } });
    expect(await b.session.tagOf("qna:e1e2e3e4e5e7")).toEqual({ tag: "67c00ae649a44b05", line: null });
    b.f.on("GET", wholeOf("qna:e1e2e3e4e5e8"), { fail: true });
    expect(await b.session.tagOf("qna:e1e2e3e4e5e8")).toEqual({ tag: null, line: "Offline: that item opens when hera answers." });
    // hera answers for another item than the one asked for: its tag is not this item's, and no path is written with it.
    b.f.on("GET", wholeOf("qna:e1e2e3e4e5e9"), { status: 200, json: { item: item("answered", { id: "qna:e1e2e3e4e5e7", tag: "67c00ae649a44b05" }) } });
    expect(await b.session.tagOf("qna:e1e2e3e4e5e9"), "another id's item").toEqual({ tag: null, line: "Offline: that item opens when hera answers." });
    expect(sentTo(b.f, "GET", wholeOf("qna:e1e2e3e4e5e9"))).toHaveLength(1);
  });

  // An answer that may not wait in the outbox, whose call got no reply, on an item that hera does not change: no frame comes for it, and a stream
  // that stays live brings no sync's page, so its row stayed out of the list until the page was loaded anew (the browser run of 2026-12-05; John's
  // "I selected 'Confirm goal', but this selection never actually happened in the session"). The tick asks the flow what the stream's silence says
  // (`streamHeard`): once hera has been heard on a live stream a minute and the margin after the request, the row is back, the answer his to give.
  it("aLiveStreamHeardAMinutePastALostAnswerPutsItsRowBack", async () => {
    const b = await following();
    const base = sample(POLL);
    const risky = sample(POLL, { seq: base.seq + 1, rev: base.rev + 1, risk: { ...base.risk, level: "risky" } });
    await b.session.changed(frame(risky));
    await settle();
    const began = b.clock.now();
    b.f.on("POST", answerOf(POLL), { fail: true });
    expect(await b.session.flow.answer(show(risky), "1", null, "screen")).toEqual({ type: "uncertain", line: "Uncertain: check the session" });
    await settle();
    expect([sending(b), b.session.stream.orderedIds.includes(POLL)], "out of the list while hera may hold it").toEqual([[POLL], false]);
    // A minute and more by the page's clock, hera last heard before the request: nothing is known.
    await b.clock.advance(70_000);
    b.session.tick(b.clock.now());
    await settle();
    expect(sending(b), "hera not heard since").toEqual([POLL]);
    // Heard a moment short of the minute and its margin; and heard past it by an engine that is live no longer.
    b.session.connectionChanged("live", { ...CONNECTION, lastHeardMs: began + 64_999 });
    b.session.tick(b.clock.now());
    b.session.connectionChanged("backoff", { ...CONNECTION, lastHeardMs: began + 65_000 });
    b.session.tick(b.clock.now());
    await settle();
    expect(sending(b), "heard too soon, or not live").toEqual([POLL]);
    b.session.connectionChanged("live", { ...CONNECTION, lastHeardMs: began + 65_000 });
    b.session.tick(b.clock.now());
    await settle();
    expect([sending(b), b.session.stream.orderedIds.includes(POLL), b.session.flow.strip.get()?.text])
      .toEqual([[], true, "Not sent \u00B7 File (2) only \u00B7 ares-pipeline \u00B7 it did not reach hera: the question is back in the list"]);
  });

  // The row of an item an answer of his to which did not go says `Not sent` (the flow's `returned`, handed on as the device's local state), from
  // hera's refusal until he opens the item, by its row, by the strip's control or as his pass comes to it: each is the session's `markOpened`.
  it("theDevicesStateNamesAnItemWhoseAnswerDidNotGoUntilItIsOpened", async () => {
    const b = await following();
    b.f.on("POST", answerOf(POLL), { status: 409, json: { error: { code: "item_changed", reason: "Item changed: look again.", args: {}, retry_after_s: null } } });
    b.f.on("GET", wholeOf(POLL), { fail: true });
    expect((await b.session.flow.answer(show(sample(POLL)), "1", null, "screen")).type).toBe("refused");
    await settle();
    expect([[...b.session.local.get().returned], b.session.stream.orderedIds.includes(POLL)]).toEqual([[POLL], true]);
    await b.session.markOpened(PERMISSION);
    expect([...b.session.local.get().returned], "another item's opening").toEqual([POLL]);
    await b.session.markOpened(POLL);
    expect([...b.session.local.get().returned]).toEqual([]);
  });

  // The rows' Positron text is fetched only while hera is heard and the page is visible, and never kept across a purge.
  it("theRowsFetchTheirPositronTextOnlyWhileLiveAndVisible", async () => {
    const b = await following();
    const answer = gate(b.f, "GET", ITEMS, { status: 200, json: { items: [fetchedPositron()] } });
    b.session.rowAppeared(POSITRON);
    b.session.rowAppeared(POLL);
    b.session.connectionChanged("backoff", CONNECTION);
    b.session.tick(b.clock.now());
    await settle();
    expect(b.f.requests).toEqual([]);
    b.session.connectionChanged("live", CONNECTION);
    b.session.tick(b.clock.now());
    await until(() => b.f.requests.length === 1);
    // The page is hidden while the fetch is out: what it brings is dropped.
    b.session.setVisible(false);
    answer.open();
    await settle();
    expect(b.session.rowCopies.get().size).toBe(0);
    // Nothing reached the text cache. A read of the item whole that hera
    // answers while the page is hidden stores nothing and gives what the
    // cache holds: null, unless the rows' reply was kept under the epoch
    // after the purge, which would give the row's copy here.
    b.f.on("GET", wholeOf(POSITRON), { status: 200, json: { item: fetchedPositron("SHARD CONTEXT WORDS") } });
    expect(await b.session.whole(POSITRON), "nothing reached the text cache").toEqual({ item: null, live: true });
    expect(sentTo(b.f, "GET", wholeOf(POSITRON))).toHaveLength(1);
    // Back in front, the row's text is asked for again, at the pace, and kept.
    b.session.setVisible(true);
    await b.clock.advance(2_000);
    b.session.tick(b.clock.now());
    await settle();
    expect(sentTo(b.f, "GET", ITEMS)).toHaveLength(2);
    expect([...b.session.rowCopies.get().keys()]).toEqual([POSITRON]);
    // A row that has gone asks for nothing.
    b.session.purge();
    b.session.rowDisappeared(POSITRON);
    await b.clock.advance(2_000);
    b.session.tick(b.clock.now());
    await settle();
    expect(sentTo(b.f, "GET", ITEMS)).toHaveLength(2);
  });

  // The owner's word of 2026-11-30, on the live page: every work session's
  // row read `Positron item`, with no title and no question, until its item
  // was opened, in the Inbox and in Read. hera's sync and its history carry
  // no Positron words (C1.6), and the page asked for them only for the rows
  // on screen, at its 10 s tick, and never for Read's. The page now asks for
  // the text of every row it draws as a sync or a page of the History brings
  // the item, with no tick and no row on screen, and holds it in memory
  // alone as before; hera unheard, or the page hidden, it asks for nothing.
  it("everyDrawnRowsPositronTextIsAskedForAsASyncOrAPageOfTheHistoryBringsIt", async () => {
    const b = await bench({ rowsAtOnce: true });
    b.f.on("GET", ITEMS, { status: 200, json: { items: [fetchedPositron()] } });
    // hera not heard: the cache's rows are drawn, and nothing is asked.
    b.session.setVisible(true);
    b.session.connectionChanged("backoff", CONNECTION);
    await b.session.changed(page(STREAM));
    await settle();
    expect(sentTo(b.f, "GET", ITEMS)).toEqual([]);
    // Heard: the one Positron row of the stream is asked for, though no row came on screen and no tick was made.
    b.session.connectionChanged("live", CONNECTION);
    await settle();
    expect(sentTo(b.f, "GET", ITEMS).map((request) => request.query)).toEqual(["ids=" + POSITRON]);
    const copy = b.session.rowCopies.get().get(POSITRON);
    expect([copy?.withheld, copy?.asker.title, copy?.ask === null]).toEqual([false, fetchedPositron().asker.title, false]);
    expect(mergeDisplay(b.session.stored(POSITRON)!, copy ?? null).withheld).toBe(false);
    // The same sync again asks nothing more.
    await b.session.changed(page(STREAM));
    await settle();
    expect(sentTo(b.f, "GET", ITEMS)).toHaveLength(1);
    // A page of the History with a work session's item that left the stream: its row is asked for too, and drawn from the copy.
    const reason = { code: "moved_on", text: "Session moved on", at: formatWireTime(T0 - 60_000) };
    const left: Item = { ...sample(POSITRON), id: "qna:0d0d0d0d0d0d", tag: "0d0d0d0d0d0d0d0d", stream: null, state: "resolved_elsewhere", reason };
    b.f.on("GET", "/v1/history", { status: 200, json: { items: [left], next_cursor: null, head: 1013 } });
    b.f.on("GET", ITEMS, { status: 200, json: { items: [{ ...fetchedPositron(), id: left.id, tag: left.tag, stream: null, state: "resolved_elsewhere", reason }] } });
    await b.clock.advance(ROW_FETCH_PACE_MS);
    await b.session.history.show();
    await settle();
    expect(sentTo(b.f, "GET", ITEMS).map((request) => request.query)).toEqual(["ids=" + POSITRON, "ids=" + left.id]);
    const titles = (copies: ReadonlyMap<string, Item>): string[] =>
      historyScreen(b.session.history.view.get(), b.clock.now(), "UTC", false, copies).days.flatMap((day) => day.rows).filter((row) => row.id === left.id).map((row) => row.title);
    expect([titles(new Map()), titles(b.session.rowCopies.get())]).toEqual([["Positron item"], [fetchedPositron().asker.title]]);
    // The page hidden: the text is purged, and a sync asks for none while nobody is at the screen.
    b.session.setVisible(false);
    await b.clock.advance(ROW_FETCH_PACE_MS);
    await b.session.changed(page([{ ...sample(POSITRON), rev: sample(POSITRON).rev + 1, seq: 2001 }]));
    await settle();
    expect([b.session.rowCopies.get().size, sentTo(b.f, "GET", ITEMS).length]).toEqual([0, 2]);
  });

  // The acceptance run of 2026-11-30 (item.spec's `thePaneTheChatAndTheSessionOpenTheirLaterScreens`, chromium-phone):
  // hera answered 429 to an item read whole. Its 30 item reads a minute are shared by the rows' reads, the reads by
  // tag and the reads of an item whole, and the page asked again for a row's text at each new `rev` of its item,
  // whether the row was on screen or not, so that a work session whose chat moves every few seconds took the item
  // screen's reads while John was on an item, with no list in sight. A row that is not on screen is asked for once:
  // as its item comes, and again after a purge or a read that failed. Its later versions are asked for when the
  // row is on screen, at the rows' pace, as before.
  it("aRowThatIsNotOnScreenIsAskedForOnceWhateverItsItemThenChangesTo", async () => {
    const b = await bench({ rowsAtOnce: true });
    const asked = (): string[] => sentTo(b.f, "GET", ITEMS).map((request) => request.query);
    const moved = (by: number): Item => ({ ...sample(POSITRON), rev: sample(POSITRON).rev + by, seq: 2000 + by });
    b.f.on("GET", ITEMS, { status: 200, json: { items: [fetchedPositron()] } });
    b.session.setVisible(true);
    b.session.connectionChanged("live", CONNECTION);
    await b.session.changed(page(STREAM));
    await settle();
    expect(asked()).toEqual(["ids=" + POSITRON]);
    // The item moves on, again and again, with no row of it on screen: nothing more is asked, at a sync, at the pace or at a tick.
    for (const by of [1, 2, 3]) {
      await b.session.changed(frame(moved(by)));
      await b.clock.advance(ROW_FETCH_PACE_MS);
      b.session.tick(b.clock.now());
      await settle();
    }
    expect(asked()).toEqual(["ids=" + POSITRON]);
    // Its row comes on screen: the version it now has is asked for, as a row on screen always was.
    b.f.on("GET", ITEMS, { status: 200, json: { items: [{ ...fetchedPositron(), rev: moved(3).rev }] } });
    b.session.rowAppeared(POSITRON);
    b.session.tick(b.clock.now());
    await settle();
    expect(asked()).toEqual(["ids=" + POSITRON, "ids=" + POSITRON]);
    expect(mergeDisplay(b.session.stored(POSITRON)!, b.session.rowCopies.get().get(POSITRON) ?? null).withheld).toBe(false);
    // Off screen again, and the item moves on, the pace long past: nothing is asked.
    b.session.rowDisappeared(POSITRON);
    await b.clock.advance(ROW_FETCH_PACE_MS);
    await b.session.changed(frame(moved(4)));
    await b.clock.advance(ROW_FETCH_PACE_MS);
    b.session.tick(b.clock.now());
    await settle();
    expect(asked()).toHaveLength(2);
    // A purge takes the text: shown again, the row that is not on screen is asked for once more, and once.
    b.session.setVisible(false);
    b.session.setVisible(true);
    await b.clock.advance(ROW_FETCH_PACE_MS);
    await b.session.changed(frame(moved(5)));
    await settle();
    await b.session.changed(frame(moved(6)));
    await b.clock.advance(ROW_FETCH_PACE_MS);
    await settle();
    expect(asked()).toHaveLength(3);
  });

  it("aReadOfARowNotOnScreenThatFailedIsAskedAgain", async () => {
    const b = await bench({ rowsAtOnce: true });
    b.f.on("GET", ITEMS, { fail: true });
    b.session.setVisible(true);
    b.session.connectionChanged("live", CONNECTION);
    await b.session.changed(page(STREAM));
    await settle();
    expect(sentTo(b.f, "GET", ITEMS)).toHaveLength(1);
    // hera answers again: the next sync asks for the row's text anew, since the first read brought nothing.
    b.f.on("GET", ITEMS, { status: 200, json: { items: [fetchedPositron()] } });
    await b.clock.advance(ROW_FETCH_PACE_MS);
    await b.session.changed(page(STREAM));
    await settle();
    expect([sentTo(b.f, "GET", ITEMS).length, b.session.rowCopies.get().has(POSITRON)]).toEqual([2, true]);
  });

  // Section 8 as J208 turned it (John's choice of 2026-12-09, "Never drop it while visible": "while the page is on screen, work-session rows
  // keep their full text and buttons however long you are away. ... The text is still dropped when the page is hidden or the tab is put
  // away."). Until that day ten minutes with no key and no pointer purged the Positron text of a page on screen, once, until his next
  // input. Now no time without input purges anything: the rows keep their text, the page may hold text, and an item is read whole with no
  // input of his. A page that is hidden purges at once, as ever, and reads again when it is shown.
  it("noTimeWithoutInputPurgesAVisiblePageAndAHiddenOneStillPurgesAtOnce", async () => {
    const b = await following();
    b.f.on("GET", ITEMS, { status: 200, json: { items: [fetchedPositron()] } });
    b.f.on("GET", wholeOf(POSITRON), { status: 200, json: { item: fetchedPositron("SHARD CONTEXT WORDS") } });
    b.session.rowAppeared(POSITRON);
    b.session.tick(b.clock.now());
    await settle();
    expect(b.session.rowCopies.get().size).toBe(1);
    const purges = b.session.purges.get();
    // Just under ten minutes, ten minutes, a little more, and an hour: nothing goes, at any tick.
    for (const ms of [599_000, 1_000, 5_000, 3_600_000]) {
      await b.clock.advance(ms);
      b.session.tick(b.clock.now());
      await settle();
      expect([b.session.purges.get(), b.session.rowCopies.get().size, b.session.holdsText, b.session.shows.get()], String(ms)).toEqual([purges, 1, true, true]);
    }
    // With no input of his, an item is read whole and kept.
    expect((await b.session.whole(POSITRON)).item?.context).toBe("SHARD CONTEXT WORDS");
    // Hidden: the purge, at once, and a read of the item keeps nothing.
    b.session.setVisible(false);
    expect([b.session.purges.get(), b.session.rowCopies.get().size, b.session.holdsText]).toEqual([purges + 1, 0, false]);
    expect((await b.session.whole(POSITRON)).item).toBeNull();
    // Shown again: the text may be held, and the item is read whole again.
    b.session.setVisible(true);
    expect([b.session.holdsText, b.session.shows.get()]).toEqual([true, true]);
    expect((await b.session.whole(POSITRON)).item?.context).toBe("SHARD CONTEXT WORDS");
  });

  // D14's two lines are shown through `line`, for 2 s.
  it("thePassingLineEndsAfterTwoSeconds", async () => {
    const b = await following();
    b.session.line.set("No item for that link.");
    await b.clock.advance(1_999);
    b.session.tick(b.clock.now());
    expect(b.session.line.get()).toBe("No item for that link.");
    await b.clock.advance(1);
    b.session.tick(b.clock.now());
    expect(b.session.line.get()).toBeNull();
    // A second line begins its own 2 s.
    b.session.line.set("Offline: that item opens when hera answers.");
    await b.clock.advance(1_000);
    b.session.line.set("No item for that link.");
    await b.clock.advance(1_500);
    b.session.tick(b.clock.now());
    expect(b.session.line.get()).toBe("No item for that link.");
  });

  // J62: `Copy id` says its word through `line` (copyId of app/copyId.ts),
  // and the same word said again while it stands has its own 2 s, since the
  // line is taken away and said again at each outcome.
  it("aCopysWordSaidAgainBeginsItsOwnTwoSeconds", async () => {
    const b = await following();
    await copyId("qna:2b3b5c56de32", () => Promise.resolve(true), b.session.line);
    await b.clock.advance(1_500);
    await copyId("qna:2b3b5c56de32", () => Promise.resolve(true), b.session.line);
    await b.clock.advance(1_500);
    b.session.tick(b.clock.now());
    expect(b.session.line.get()).toBe("Copied");
    await b.clock.advance(500);
    b.session.tick(b.clock.now());
    expect(b.session.line.get()).toBeNull();
  });

  // The theme is the theme controller's key of the one settings record: what the session writes never puts an older theme back.
  it("theSessionsSettingsKeepTheThemeTheStoreHolds", async () => {
    const b = await bench();
    await b.settings.write({ ...(await b.settings.read()), theme: "dark" });
    await b.session.saveSettings({ ...b.session.settings.get(), hold_seconds: 5 });
    expect(await b.settings.read()).toEqual({ ...DEFAULT_SETTINGS, quick_replies: [], hold_seconds: 5, theme: "dark" });
    expect(b.session.settings.get()).toMatchObject({ hold_seconds: 5, theme: "dark" });
  });

  // The fleet plan's row N1, whose `showsText` is the cell `shows` here, with
  // `holdsText` as its value: no read of the fleet, of a detail or of a pane
  // begins while the page may show no text. It is true while the page is
  // visible and the session is not closed, however long he makes no input
  // (J208).
  it("showsTextFollowsVisibilityAndTheCloseAndNoTimeWithoutInput", async () => {
    const b = await bench();
    const may = (): boolean[] => [b.session.shows.get(), b.session.holdsText];
    expect(may()).toEqual([false, false]);
    b.session.setVisible(true);
    expect(may()).toEqual([true, true]);
    b.session.setVisible(false);
    expect(may()).toEqual([false, false]);
    b.session.setVisible(true);
    expect(may()).toEqual([true, true]);
    // Ten minutes with no input, and more: no purge, and the page may show text as before. An input changes nothing of it.
    const purges = b.session.purges.get(), told: boolean[] = [];
    const untold = b.session.shows.subscribe((shows) => told.push(shows));
    for (const ms of [600_000, 1_000, 3_600_000]) {
      await b.clock.advance(ms);
      b.session.tick(b.clock.now());
      expect([b.session.purges.get(), ...may()], String(ms)).toEqual([purges, true, true]);
    }
    b.session.inputNoted();
    expect([b.session.purges.get(), ...may(), told]).toEqual([purges, true, true, []]);
    untold();
    // The close: the cell tells it once, and nothing John does afterwards brings it back.
    b.session.shows.subscribe((shows) => told.push(shows));
    await b.session.close();
    expect([...may(), told]).toEqual([false, false, [false]]);
    b.session.inputNoted();
    b.session.setVisible(true);
    expect([...may(), told]).toEqual([false, false, [false]]);
    // Nor does the page's coming to the front bring it back to a session that was closed while hidden.
    const hidden = await bench();
    await hidden.session.close();
    hidden.session.setVisible(true);
    hidden.session.inputNoted();
    expect([hidden.session.shows.get(), hidden.session.holdsText]).toEqual([false, false]);
  });

  // A listener of `shows` that throws at the close keeps nothing of the close from being done: the Positron text still goes.
  it("aListenerOfShowsThatThrowsAtTheCloseKeepsNothingOfTheCloseFromBeingDone", async () => {
    const b = await bench();
    b.session.setVisible(true);
    const thrown = new Error("a listener of shows");
    b.session.shows.subscribe(() => {
      throw thrown;
    });
    const purges = b.session.purges.get();
    await b.session.close();
    expect([b.session.shows.get(), b.session.purges.get(), b.faults]).toEqual([false, purges + 1, [thrown]]);
  });
});

describe("one session for a pairing: what the flow, the stream and the log are told", () => {
  // The flow is shown the holds each change brought, and the snapshots of the items it watches though no write marks them.
  it("theFlowIsShownTheHoldsAndTheItemsItWatches", async () => {
    const b = await following();
    // A hold hera dropped shows its reason, and the item is no longer sending.
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    await b.session.swipeAnswer(show(sample(POLL)), "1", false);
    expect(sending(b)).toEqual([POLL]);
    await b.session.changed(change({ holds: [hold(H, "answer", POLL, "dropped", { reason: { code: "not_sent_restart", text: "Not sent: gateway restarted",
      at: "2026-11-07T22:20:06.000Z" } })] }));
    expect([sending(b), b.session.flow.strip.get()?.text, displayed(b).includes(POLL)]).toEqual([[], "Not sent: gateway restarted", true]);

    // A steward's letter settles on `sent`, and its item is watched on for the receipt the steward's turn leaves.
    b.f.on("POST", answerOf(STQ), accepted(H2, "answer", STQ));
    await b.session.flow.answer(show(sample(STQ)), "A", null, "screen");
    const answerId = String(bodiesTo(b.f, answerOf(STQ))[0]!.answer_id);
    const letter = (seq: number, state: string, text: string): Item => sample(STQ, { seq, rev: seq - 1000, state: "answered", stream: null,
      answer: answerOfDevice(answerId, { state, code: null, text, at: null }, { path: "screen", choice: "A" }) });
    await b.session.changed(frame(letter(1013, "sent", "Sent to ingest-steward")));
    expect([sending(b), b.session.flow.strip.get()?.text]).toEqual([[], "Sent to ingest-steward"]);
    await b.clock.advance(2_000);
    b.session.tick(b.clock.now());
    expect(b.session.flow.strip.get()).toBeNull();
    await b.session.changed(frame(letter(1014, "applied", "\u2713 Applied")));
    expect(b.session.flow.strip.get()).toMatchObject({ text: "\u2713 Applied", tone: "success" });
  });

  // CC-236. hera drops an answer's hold as its question goes, behind the Undo of the next one: the hold's end names no reason, and the item, which is
  // sending no more and has left the stream, comes in a later frame. The flow is shown it all the same, and says that the answer did not go.
  it("theFlowIsShownTheItemOfAnAnswerDroppedWithItsQuestion", async () => {
    const b = await following(), at = "2026-11-07T22:20:06.000Z";
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    b.f.on("POST", answerOf(STQ), accepted(H2, "answer", STQ));
    b.f.on("DELETE", holdOf(H2), cancelled(H2, "answer", STQ));
    await b.session.flow.answer(show(sample(POLL)), "1", null, "screen");
    const answerId = String(bodiesTo(b.f, answerOf(POLL))[0]!.answer_id);
    await b.session.flow.answer(show(sample(STQ)), "A", null, "screen");
    await b.session.changed(change({ holds: [hold(H, "answer", POLL, "dropped", { reason: { code: "resolved", text: "Not sent", at } })] }));
    expect(sending(b)).toEqual([STQ]);
    await b.session.changed(frame(sample(POLL, { seq: 1013, rev: 9, state: "resolved_elsewhere", stream: null, reason: { code: "question_gone", text: "Question gone", at },
      answer: answerOfDevice(answerId, { state: "dropped", code: "resolved", text: "Not sent", at }) })));
    expect([b.session.flow.strip.get()?.undoable, b.session.flow.strip.get()?.target]).toEqual([true, STQ]);
    expect(await b.session.flow.undo()).toEqual({ type: "undone" });
    expect(b.session.flow.strip.get()).toMatchObject({ text: "Not sent \u00B7 File (2) only \u00B7 ares-pipeline \u00B7 Question gone", tone: "danger", untilMs: null, shut: true });
  });

  // hera's later word of an item that is out of the stream changes neither the stream's rows nor the device's marks: the session says of every change
  // it takes that one came (`changes`), by which the item's screen looks again at the item it shows and at those marked read in its pass.
  it("everyChangeTheSessionTakesIsToldEvenWhereNeitherTheStreamNorTheMarksMove", async () => {
    const b = await following();
    const told = { stream: 0, local: 0 };
    b.session.stream.view.subscribe(() => { told.stream += 1; });
    b.session.local.subscribe(() => { told.local += 1; });
    const before = b.session.changes.get();
    // The notice has left the stream, read; then hera says more of it there, its state alone.
    await b.session.changed(frame(sample(NOTICE, { seq: 1013, rev: 2, state: "held", stream: null })));
    const after = { ...told }, count = b.session.changes.get();
    await b.session.changed(frame(sample(NOTICE, { seq: 1014, rev: 3, state: "marked_read", stream: null })));
    expect([count - before, b.session.changes.get() - count, told, b.session.stored(NOTICE)?.state]).toEqual([1, 1, after, "marked_read"]);
  });

  // J100, with the coordinator's word of 2026-12-02: the counts "change at the tap, not after hera's 202 ... undone if the answer is refused". The
  // session takes out of hera's numbers the item John has just dealt with, for the stream's title and its sections' headers and for the page's
  // navigation and title (`shownCounts`), and never lets the number he read go back up between hera's event of the item and the counts after it.
  it("theCountsChangeAtThePressAndComeBackWhenHeraRefuses", async () => {
    // hera's counts with the sections' numbers, as a gateway since J82 sends them.
    const SECTIONED = { ...COUNTS, questions: 7, chats: 2, notices: 2 };
    const b = await following();
    await b.session.changed(change({ counts: SECTIONED }));
    const read = (): unknown[] => [b.session.counts?.unread, b.session.shownCounts.get()?.badge, b.session.stream.view.get().headers.questions, b.session.stream.view.get().title];
    const n = SECTIONED.unread, badge = SECTIONED.badge, questions = SECTIONED.questions;
    const title = (unread: number): string => b.session.stream.view.get().title.replace(/^Inbox \d+/, "Inbox " + unread);
    expect(read()).toEqual([n, badge, "QUESTIONS " + questions, title(n)]);
    expect(b.session.counts, "hera's own numbers while nothing is dealt with").toBe(SECTIONED);
    // His press, hera's answer still out: the numbers are one down already, each that the poll is counted in.
    const posted = gate(b.f, "POST", answerOf(POLL), accepted(H, "answer", POLL));
    const answering = b.session.swipeAnswer(show(sample(POLL)), "1", false);
    await until(() => sending(b).includes(POLL));
    const down = [n - 1, badge - 1, "QUESTIONS " + (questions - 1), title(n - 1)];
    expect(read()).toEqual(down);
    posted.open();
    await answering;
    // hera's event of the item, held and out of the stream, comes before the counts that follow from it: the numbers stay as he read them.
    await b.session.changed(frame(sample(POLL, { seq: 1013, rev: 2, state: "held", stream: null })));
    expect(read()).toEqual(down);
    // hera's counts, without the item by themselves: shown as they are, and nothing is taken out twice.
    const heras = { ...SECTIONED, unread: n - 1, blocking: SECTIONED.blocking - 1, questions: questions - 1, badge: badge - 1 };
    await b.session.changed(change({ counts: heras }));
    expect([b.session.counts, b.session.shownCounts.get(), read()]).toEqual([heras, heras, down]);

    // A press hera refuses: one down at the press, and back as it was when the refusal lifts the mark.
    const refused = await following();
    await refused.session.changed(change({ counts: SECTIONED }));
    const held = gate(refused.f, "POST", readOf(NOTICE), { status: 409, json: refusal("item_changed", "This item changed.") });
    const reading = refused.session.flow.write({ type: "read" }, show(sample(NOTICE)));
    await until(() => sending(refused).includes(NOTICE));
    expect([refused.session.counts?.unread, refused.session.shownCounts.get()?.unread, refused.session.stream.view.get().headers.notices])
      .toEqual([n - 1, n - 1, "NOTICES " + (SECTIONED.notices - 1)]);
    held.open();
    await reading;
    await until(() => !sending(refused).includes(NOTICE));
    expect([refused.session.counts, refused.session.shownCounts.get(), refused.session.stream.view.get().headers.notices]).toEqual([SECTIONED, SECTIONED, "NOTICES " + SECTIONED.notices]);
  });

  // An item its own write took out of the stream, settled there, comes back into the model's rows at once when it is in the stream again (J91: the
  // model holds no arrival back; where the row then stands is the list's own to say, stable.ts).
  it("anItemSettledOutOfTheStreamUnderItsOwnWriteComesBackIntoTheStreamsRows", async () => {
    const b = await following();
    b.f.on("POST", readOf(NOTICE), accepted(H, "read", NOTICE));
    await b.session.flow.write({ type: "read" }, show(sample(NOTICE)));
    await b.session.changed(frame(sample(NOTICE, { seq: 1013, rev: 2, state: "held", stream: null })));
    expect([sending(b), displayed(b).includes(NOTICE)]).toEqual([[NOTICE], false]);
    // The hold applies: the notice is read, out of the stream, and the write has settled.
    await b.session.changed(change({ items: [NOTICE], snapshots: [sample(NOTICE, { seq: 1015, rev: 3, state: "read", stream: null })],
      holds: [hold(H, "read", NOTICE, "applied")] }));
    expect([sending(b), displayed(b).includes(NOTICE)]).toEqual([[], false]);
    // Marked unread elsewhere, it comes back.
    await b.session.changed(frame(sample(NOTICE, { seq: 1017, rev: 4 })));
    expect(displayed(b).includes(NOTICE)).toBe(true);
  });

  // A snapshot hera has replaced with one that could not be read says nothing of what hera took.
  it("aSupersededSnapshotIsNotShownToTheFlow", async () => {
    const b = await following();
    const posted = gate(b.f, "POST", answerOf(POLL), { fail: true });
    const swipe = b.session.swipeAnswer(show(sample(POLL)), "1", false);
    await until(() => b.f.requests.length === 1);
    await b.session.flow.undo();
    posted.open();
    await swipe;
    expect(sending(b)).toEqual([POLL]);
    // hera updates the item in a form this build cannot read, and a sync a minute on reaches its head.
    await b.session.changed(change({ items: [POLL], unread: [POLL] }));
    await b.clock.advance(61_000);
    await b.session.changed(page([], { serverTime: formatWireTime(T0 + 61_000) }));
    expect(sending(b), "the old snapshot, without the answer, is no word of hera's").toEqual([POLL]);
    await b.session.changed(page([sample(POLL, { seq: 1014, rev: 2 })], { serverTime: formatWireTime(T0 + 62_000) }));
    expect(sending(b)).toEqual([]);
  });

  // The same where the two came in one page of a catch-up (the fix wave's
  // ruling R3, the review's S3): the page brought a snapshot of the item that
  // could be read and then an update of it that could not, so the change
  // carries the snapshot and names the item among those whose latest word
  // was not read. That snapshot is no word of hera's either.
  it("aSnapshotWhoseLaterUpdateInItsPageCouldNotBeReadIsNotShownToTheFlow", async () => {
    const b = await following();
    const posted = gate(b.f, "POST", answerOf(POLL), { fail: true });
    const swipe = b.session.swipeAnswer(show(sample(POLL)), "1", false);
    await until(() => b.f.requests.length === 1);
    await b.session.flow.undo();
    posted.open();
    await swipe;
    expect(sending(b)).toEqual([POLL]);
    await b.clock.advance(61_000);
    await b.session.changed(page([sample(POLL, { seq: 1050, rev: 2 })], { unread: [POLL], serverTime: formatWireTime(T0 + 61_000) }));
    expect(b.session.stored(POLL)).toMatchObject({ rev: 2, superseded: true });
    expect(sending(b), "the snapshot the page brought, without the answer, is no word of hera's").toEqual([POLL]);
    await b.session.changed(page([sample(POLL, { seq: 1052, rev: 3 })], { serverTime: formatWireTime(T0 + 62_000) }));
    expect(sending(b)).toEqual([]);
  });

  // The design, 7.6 item 5: the engine checks each item a sync brings, and the
  // session each item it reads from hera itself, which is what the item's
  // screen and a Positron row show.
  it("theDevelopmentCheckCoversEachItemTheSessionReadsItself", async () => {
    const wrong = "0".repeat(64);
    let on = true;
    const b = await following({ checkDigests: () => on });
    // The item read whole: a digest that is not its own is told, and hera's own is not.
    b.f.on("GET", wholeOf(POLL), { status: 200, json: { item: item("c17-poll", { display_digest: wrong }) } });
    expect((await b.session.whole(POLL)).item?.id).toBe(POLL);
    await settle();
    expect(b.mismatches).toEqual([POLL]);
    // Each read below is hera's own: a purge ends the copy that landed, which would serve the asker with no read (the ruling R1).
    b.session.purge();
    b.f.on("GET", wholeOf(POLL), { status: 200, json: { item: item("c17-poll") } });
    await b.session.whole(POLL);
    await settle();
    expect([b.mismatches, sentTo(b.f, "GET", wholeOf(POLL)).length]).toEqual([[POLL], 2]);
    // The rows' Positron text.
    b.f.on("GET", ITEMS, { status: 200, json: { items: [{ ...fetchedPositron(), display_digest: wrong }] } });
    b.session.rowAppeared(POSITRON);
    b.session.tick(b.clock.now());
    await settle();
    expect([...b.session.rowCopies.get().keys()]).toEqual([POSITRON]);
    expect(b.mismatches).toEqual([POLL, POSITRON]);
    // While the check is off, as against a production gateway, nothing is told.
    on = false;
    b.session.purge();
    b.f.on("GET", wholeOf(POLL), { status: 200, json: { item: item("c17-poll", { display_digest: wrong }) } });
    await b.session.whole(POLL);
    await settle();
    expect([b.mismatches, sentTo(b.f, "GET", wholeOf(POLL)).length]).toEqual([[POLL, POSITRON], 3]);
    // The item a link's tag names, which the page did not hold.
    const linked = await bench({ checkDigests: () => true });
    await live(linked);
    linked.f.on("GET", ITEMS, { status: 200, json: { item: item("c17-steward", { context: null, display_digest: wrong }) } });
    expect(await linked.session.resolveTag(STEWARD_TAG)).toEqual({ type: "item", id: STEWARD, tag: STEWARD_TAG });
    await settle();
    expect(linked.mismatches).toEqual([STEWARD]);
    // And a session that was given no check tells nothing.
    const plain = await following();
    plain.f.on("GET", wholeOf(POLL), { status: 200, json: { item: item("c17-poll", { display_digest: wrong }) } });
    expect((await plain.session.whole(POLL)).item?.id).toBe(POLL);
    await settle();
    expect(plain.mismatches).toEqual([]);
  });

  // The rows' fetch checks every item it read, whether or not it keeps it
  // (C5.1; the design, 7.6 item 5): the two rules met in one line when the
  // fix rounds were merged, the check of what the session reads itself and
  // the dropping of what came of an item that was marked while its fetch was
  // out (the closing review's n4). A Positron row is marked as superseded
  // while its read is out, and hera's answer serves it under a digest that
  // is not its own: the mismatch is told, and the copy is kept nowhere. Were
  // only the kept items checked, nothing would be told of this one.
  it("anItemTheRowsFetchReadIsCheckedThoughItIsNotKept", async () => {
    const wrong = "0".repeat(64);
    const b = await following({ checkDigests: () => true });
    const answer = gate(b.f, "GET", ITEMS, { status: 200, json: { items: [{ ...fetchedPositron(), display_digest: wrong }] } });
    b.session.rowAppeared(POSITRON);
    b.session.tick(b.clock.now());
    await until(() => sentTo(b.f, "GET", ITEMS).length === 1);
    // The mark comes while the read is out.
    await b.session.changed(change({ items: [POSITRON], unread: [POSITRON] }));
    expect([b.session.marksOf(POSITRON), b.mismatches]).toEqual([1, []]);
    answer.open();
    await settle();
    expect(b.mismatches, "the item read is checked, though it was marked since").toEqual([POSITRON]);
    // Nothing of it is kept: the row has no copy, and neither has the text cache, which a read of the withheld form passes over.
    expect(b.session.rowCopies.get().has(POSITRON)).toBe(false);
    b.f.on("GET", wholeOf(POSITRON), { status: 200, json: { item: sample(POSITRON) } });
    expect((await b.session.whole(POSITRON)).item).toBeNull();
    // An item of the same answer that was not marked is checked and kept, as before.
    const plain = await following({ checkDigests: () => true });
    plain.f.on("GET", ITEMS, { status: 200, json: { items: [{ ...fetchedPositron(), display_digest: wrong }] } });
    plain.session.rowAppeared(POSITRON);
    plain.session.tick(plain.clock.now());
    await settle();
    expect([plain.mismatches, [...plain.session.rowCopies.get().keys()]]).toEqual([[POSITRON], [POSITRON]]);
  });

  // The time log counts only while the page is visible: the session starts hidden, and tells the log of each showing and hiding.
  it("theTimeLogCountsOnlyWhileThePageIsVisible", async () => {
    const b = await bench();
    await b.session.changed(page(STREAM));
    b.session.timing.opened(sample(POLL));
    await b.clock.advance(5_000);
    b.session.setVisible(true);
    await b.clock.advance(3_000);
    b.session.setVisible(false);
    await b.clock.advance(7_000);
    await b.session.timing.closed(POLL, "left", null, null);
    expect((await logged(b)).map((record) => record.active_ms)).toEqual([3_000]);
  });

  // S5.6: the verdict is read again after a swipe answer, so the full swipe goes off with the answer that tips it.
  it("theFullSwipeIsJudgedAgainAfterEachSwipeAnswer", async () => {
    const b = await following();
    const ids = Array.from({ length: 49 }, (_, n) => "qna:" + (n + 1).toString(16).padStart(12, "0"));
    for (const id of ids) await b.session.timing.swipeAnswered(sample(POLL, { id }), "1", true);
    await b.session.timing.corrected(ids[0]!);
    await b.session.timing.corrected(ids[1]!);
    expect(b.session.fullSwipe.get(), "49 answers are too few to judge").toBe(true);
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    await b.session.swipeAnswer(show(sample(POLL)), "1", true);
    expect(b.session.fullSwipe.get(), "2 of 50 corrected").toBe(false);
    expect(b.session.settings.get()).toMatchObject({ full_swipe: "automatic", full_swipe_trip_corrected: 2, full_swipe_trip_answers: 50 });
    // A swipe that is no full swipe counts in neither number, and the trip stands.
    expect(rowActions(sample(STQ), b.session.local.get(), b.session.fullSwipe.get(), false).leadingFullSwipe).toBe(false);
  });

  // The design, 7.8: all tabs of a browser are one device on one database,
  // and nothing tells a tab of what another tab wrote to the outbox. So the
  // tick reads the outbox again, and a row says that its answer waits, or
  // waits no more, a second after another tab made it so (found by
  // e2e/tabs.spec.ts: a second tab offered a question's answers while the
  // first tab's answer to it waited).
  it("anAnswerAnotherTabKeptMarksItsRowAtTheNextTick", async () => {
    const b = await following();
    b.session.connectionChanged("backoff", CONNECTION);
    // Another tab of the browser, offline as this one is, keeps an answer in the one database: it is the one device, with that device's outbox.
    const others = new Outbox(b.db, DEVICE);
    await waiting(sample(POLL), T0, "screen")(b.db);
    await settle();
    expect(queued(b), "nothing has told this tab").toEqual([]);
    b.session.tick(b.clock.now());
    await settle();
    expect(queued(b)).toEqual([POLL]);
    expect(rowActions(sample(POLL), b.session.local.get(), b.session.fullSwipe.get(), false).leading, "the row offers Open alone, and no second answer")
      .toEqual([{ type: "open" }]);
    // The other tab sends it, and it leaves the database: this tab's row waits no more.
    for (const entry of await others.all()) await others.remove(entry.id);
    b.session.tick(b.clock.now());
    await settle();
    expect(queued(b)).toEqual([]);
    // The reading sends nothing: an answer goes at a flush, under its lock.
    expect(b.f.requests).toEqual([]);
  });

  // The tick reads the outbox as every other reading of this device does
  // (store/outbox.ts): an entry given under another device, which a window on
  // an ended pairing left in the one database, is none of this tab's, and
  // marks no row; and an entry of which another tab has tried a send is
  // still in the store, and still reads as waiting.
  it("theTicksReadingListsATriedEntryAndNoOtherDevices", async () => {
    const b = await following();
    b.session.connectionChanged("backoff", CONNECTION);
    await new Outbox(b.db, "0a1b2c3d4e5f").enqueueAnswer(show(sample(POLL)), { key: "1", condition: null, path: "screen", answerId: newUuid(),
      givenAt: formatWireTime(T0), holdMs: 3000, tried: false });
    b.session.tick(b.clock.now());
    await settle();
    expect([queued(b), await recordsOf(b.db, "outbox")]).toEqual([[], [expect.objectContaining({ device_id: "0a1b2c3d4e5f" })]]);
    // This device's own tab keeps one, and tries a send of it that is not yet answered.
    const others = new Outbox(b.db, DEVICE);
    await waiting(sample(POLL), T0, "screen")(b.db);
    const [mine] = await others.all();
    expect(await others.markTried(mine!.id)).toBe(true);
    b.session.tick(b.clock.now());
    await settle();
    expect(queued(b)).toEqual([POLL]);
    expect(b.f.requests).toEqual([]);
  });

  // One reading of the outbox at a time: a tick that comes while one is on its way asks for no second.
  it("aTickWhileTheOutboxIsBeingReadAsksForNoSecondReading", async () => {
    const b = await following();
    let opened = 0;
    const transaction = b.db.transaction.bind(b.db);
    b.db.transaction = (...args: Parameters<IDBDatabase["transaction"]>) => {
      if (args[0] === "outbox") opened += 1;
      return transaction(...args);
    };
    const readsOf = async (ticks: number): Promise<number> => {
      opened = 0;
      for (let n = 0; n < ticks; n += 1) b.session.tick(b.clock.now());
      await settle();
      return opened;
    };
    const one = await readsOf(1);
    expect(one, "a tick reads the outbox").toBeGreaterThan(0);
    expect(await readsOf(3), "three ticks in one turn read it once").toBe(one);
    expect(await readsOf(1), "and the tick after the reading has ended reads it again").toBe(one);
  });

  // The tick's reading is taken at the tick's own time, so 7.5's 600 s are
  // judged at each tick as they are at a flush: an answer that waits while
  // hera cannot be reached reads `queued` and nothing else for 600 s after
  // its tap, and at the first tick 600 s or more after it the answer heads
  // its run for review and its item's bar reads its line, with no flush, no
  // change of the stream and no tap between. Before the tick read the
  // outbox, the review row came only at the next flush or the next write of
  // this tab to its outbox.
  it("aWaitingAnswerHeadsItsRunForReviewAtTheFirstTick600SAfterItsTap", async () => {
    // The answer is this tab's own, kept at T0 by an earlier visit, and hera is not heard: the page is shown its stream, and nothing flushes.
    const b = await bench({ prepare: waiting(sample(POLL), T0, "screen") });
    b.session.setVisible(true);
    b.session.connectionChanged("backoff", CONNECTION);
    await b.session.changed(page(STREAM));
    await settle();
    const heads = (): unknown[] => b.session.stream.view.get().sections.questions.filter((row) => row.type === "notSent");
    const lines = (): [string, string][] => [...b.session.local.get().reviewLines];
    expect([queued(b), heads(), lines()]).toEqual([[POLL], [], []]);
    // One millisecond inside the 600 s: the answer still goes by itself, and nothing is under review.
    await b.clock.advance(OUTBOX_WINDOW_MS - 1);
    b.session.tick(b.clock.now());
    await settle();
    expect([queued(b), heads(), lines()]).toEqual([[POLL], [], []]);
    // At 600 s to the millisecond it goes only on John's Send: the tick alone puts it under the review.
    await b.clock.advance(1);
    b.session.tick(b.clock.now());
    await settle();
    expect(b.session.stream.view.get().sections.questions[0]).toEqual({ type: "notSent", count: 1 });
    expect(lines()).toEqual([[POLL, "Answer 1, given " + hm(T0, "UTC") + " offline"]]);
    expect(queued(b)).toEqual([POLL]);
    // The reading sent nothing, and the answer is kept as it was.
    expect(sentTo(b.f, "POST", answerOf(POLL))).toEqual([]);
    expect(await recordsOf(b.db, "outbox")).toHaveLength(1);
  });
});

describe("one session for a pairing: the coordinator's rulings", () => {
  // S5, SR2: an update of an item that could not be read leaves the old snapshot unanswerable on screen.
  it("anItemUpdatedInAFormThatCannotBeReadNeedsThePaneUntilASnapshotThatCanBeRead", async () => {
    const b = await following();
    const before = b.session.stored(POLL)!;
    expect(rowActions(before, b.session.local.get(), true, false).leading[0]).toMatchObject({ type: "answer", key: "1" });
    // The change names the item, brings no snapshot of it, and says that its latest word could not be read.
    await b.session.changed(change({ items: [POLL], unread: [POLL] }));
    const held = b.session.stored(POLL)!;
    expect(held.superseded).toBe(true);
    expect(presentRow(held, b.session.local.get(), b.clock.now(), "UTC").marks).toEqual([{ kind: "needsPane" }]);
    expect(rowActions(held, b.session.local.get(), true, false).leading).toEqual([{ type: "open" }]);
    expect(answerBar(held, null, "standard", b.session.local.get())).toEqual({ type: "needsPane", reason: "Answer at the terminal." });
    expect(await b.session.flow.answer(show(held), "1", null, "screen")).toEqual({ type: "refused", line: "Answer at the terminal." });
    expect(b.session.stream.rows.find((row) => row.id === POLL)?.superseded).toBe(true);
    expect(b.f.requests).toEqual([]);
    // The next snapshot that can be read clears it.
    await b.session.changed(frame(sample(POLL, { seq: 1014, rev: 2 })));
    const now = b.session.stored(POLL)!;
    expect(now.superseded).toBe(false);
    expect(answerBar(now, null, "standard", b.session.local.get()).type).toBe("options");
    // An item out of the stream is marked the same way.
    await b.session.changed(change({ items: ["qna:e1e2e3e4e5e6"], unread: ["qna:e1e2e3e4e5e6"] }));
    expect(b.session.stored("qna:e1e2e3e4e5e6")?.superseded).toBe(true);
  });

  // The fix wave's ruling R3 (the review's S3). A page of a catch-up carries
  // every event since the cursor, so a snapshot of an item that could be read
  // and then an update of it that could not come in one change: the engine
  // reports the snapshot, and names the item in `unread`. The session takes
  // the snapshot and then marks it, as it marks one a frame of the stream
  // could not bring: the row offers Open alone, the bar needs the pane and
  // the flow refuses. The other order, an update that could not be read and
  // then a snapshot that could, leaves the item clear.
  it("aSnapshotFollowedInItsPageByAnUpdateThatCannotBeReadNeedsThePane", async () => {
    const b = await following();
    await b.session.changed(page([sample(POLL, { seq: 1050, rev: 2 })], { unread: [POLL] }));
    const held = b.session.stored(POLL)!;
    expect([held.seq, held.rev, held.superseded]).toEqual([1050, 2, true]);
    expect(presentRow(held, b.session.local.get(), b.clock.now(), "UTC").marks).toEqual([{ kind: "needsPane" }]);
    expect(rowActions(held, b.session.local.get(), true, false).leading).toEqual([{ type: "open" }]);
    expect(rowKeyAnswer(held, b.session.local.get(), false, { type: "choose", index: 0 })).toBeNull();
    expect(answerBar(held, null, "standard", b.session.local.get())).toEqual({ type: "needsPane", reason: "Answer at the terminal." });
    expect(await b.session.flow.answer(show(held), "1", null, "screen")).toEqual({ type: "refused", line: "Answer at the terminal." });
    expect(b.session.stream.rows.find((row) => row.id === POLL)?.superseded).toBe(true);
    expect(b.f.requests).toEqual([]);
    // The other order in one page: the update that could not be read came first, and the snapshot is the item's latest word.
    await b.session.changed(page([sample(POLL, { seq: 1053, rev: 3 })]));
    const now = b.session.stored(POLL)!;
    expect([now.rev, now.superseded, answerBar(now, null, "standard", b.session.local.get()).type]).toEqual([3, false, "options"]);
    // An item out of the stream is marked the same way, and one the session does not hold is passed over.
    const gone = sample(NOTICE, { seq: 1054, rev: 3, state: "read", stream: null });
    await b.session.changed(page([gone], { unread: [NOTICE, "qna:0000000000ff"] }));
    expect([b.session.stored(NOTICE)?.superseded, b.session.stored("qna:0000000000ff")]).toEqual([true, null]);
  });

  // The residual round's C5 (R2's residue). A copy with its text that a row
  // holds, or the text cache, was read before the item's latest word, when
  // that word could not be read: each mark of the item lets go of both, so
  // that the row shows the marked snapshot, which offers Open alone, whatever
  // `rev` the copy had; the text is asked for again; and what a fetch begun
  // before the mark brings back is not kept, for the row or for a read of
  // the item whole.
  it("aCopyReadBeforeAnUpdateThatCannotBeReadIsLetGoByTheRowsAndTheTextCache", async () => {
    const b = await following();
    const shownOnTheRow = (): Item => mergeDisplay(b.session.stored(POSITRON)!, b.session.rowCopies.get().get(POSITRON) ?? null);
    // What the row shows: its `rev`, whether its text is there, and whether it is the marked snapshot, which takes no answer.
    const onTheRow = (): unknown[] => [shownOnTheRow().rev, shownOnTheRow().withheld, shownOnTheRow().superseded];
    expect(b.session.marksOf(POSITRON)).toBe(0);
    await b.session.changed(change({ items: [POSITRON], unread: [POSITRON] }));
    expect([b.session.marksOf(POSITRON), b.session.stored(POSITRON)!.superseded, b.session.stored(POSITRON)!.rev]).toEqual([1, true, 1]);
    // The row's read, made after that mark, brings the later version, with its text: the row shows it.
    b.f.on("GET", ITEMS, { status: 200, json: { items: [{ ...fetchedPositron(), rev: 2 }] } });
    b.session.rowAppeared(POSITRON);
    b.session.tick(b.clock.now());
    await settle();
    expect([b.session.rowCopies.get().get(POSITRON)?.rev, onTheRow()]).toEqual([2, [2, false, false]]);
    // hera now holds a third version, which cannot be read either. The reply to the row's next read stands at a gate.
    const third = gate(b.f, "GET", ITEMS, { status: 200, json: { items: [{ ...fetchedPositron(), rev: 3 }] } });
    await b.session.changed(change({ items: [POSITRON], unread: [POSITRON] }));
    expect([b.session.marksOf(POSITRON), b.session.rowCopies.get().has(POSITRON), onTheRow()]).toEqual([2, false, [1, true, true]]);
    expect(rowActions(shownOnTheRow(), b.session.local.get(), true, false).leading).toEqual([{ type: "open" }]);
    // The text cache let its copy go too: a read whose answer is the withheld form, which the cache passes over, gives what the cache holds.
    b.f.on("GET", wholeOf(POSITRON), { status: 200, json: { item: sample(POSITRON) } });
    expect((await b.session.whole(POSITRON)).item, "the text cache holds no copy of it either").toBeNull();
    // The text is asked for again, at the pace; a mark that comes while that read is out leaves nothing of it kept.
    await b.clock.advance(2_000);
    b.session.tick(b.clock.now());
    await until(() => sentTo(b.f, "GET", ITEMS).length === 2);
    await b.session.changed(change({ items: [POSITRON], unread: [POSITRON] }));
    third.open();
    await settle();
    expect([b.session.rowCopies.get().has(POSITRON), onTheRow()]).toEqual([false, [1, true, true]]);
    // And it is asked for once more: that read, begun after the latest mark, is kept.
    await b.clock.advance(2_000);
    b.session.tick(b.clock.now());
    await settle();
    expect([sentTo(b.f, "GET", ITEMS).length, b.session.rowCopies.get().get(POSITRON)?.rev, onTheRow()]).toEqual([3, 3, [3, false, false]]);
  });

  // The same for a read of the item whole: one begun before a mark gives
  // nothing and keeps nothing, a personal item's and a Positron item's alike;
  // one begun after it gives what hera sent.
  it("aWholeReadBegunBeforeAnUpdateThatCannotBeReadGivesNothing", async () => {
    const b = await following();
    for (const [id, served] of [[POLL, { ...sample(POLL), context: "POLL CONTEXT", rev: 2 }], [POSITRON, { ...fetchedPositron("SHARD CONTEXT"), rev: 2 }]] as const) {
      const held = gate(b.f, "GET", wholeOf(id), { status: 200, json: { item: served } });
      const reading = b.session.whole(id);
      await until(() => sentTo(b.f, "GET", wholeOf(id)).length === 1);
      await b.session.changed(change({ items: [id], unread: [id] }));
      held.open();
      expect(await reading, id).toEqual({ item: null, live: true });
      b.f.on("GET", wholeOf(id), { status: 404, json: refusal("not_found", "Item not found.") });
      expect((await b.session.whole(id)).item, id + ": nothing of the first read was kept").toBeNull();
      b.f.on("GET", wholeOf(id), { status: 200, json: { item: served } });
      expect((await b.session.whole(id)).item, id).toMatchObject({ rev: 2, withheld: false });
    }
  });

  it("aResyncMakesTheStreamExactlyWhatItBroughtAndSyncedWaitsForTheNextHead", async () => {
    const b = await following();
    const read = generation(b);
    expect([b.session.synced.get(), displayed(b).length]).toEqual([true, 11]);
    // After a 410: the open items hera lists, which a catch-up follows.
    await b.session.changed(change({ items: [POLL, STQ], snapshots: [sample(POLL), sample(STQ)], resynced: true }));
    expect(displayed(b)).toEqual([STQ, POLL]);
    expect(b.session.synced.get()).toBe(false);
    expect(b.session.stream.departedSince(read).size).toBe(9);
    // What the stream held besides is kept among the items out of it, and is not to be answered from.
    expect(b.session.stored(MENU)).toMatchObject({ id: MENU, superseded: true });
    await b.session.changed(page([]));
    expect(b.session.synced.get()).toBe(true);
    // A cache emptied under the engine reports nothing: the stream is empty, and no sync has ended on it.
    await b.session.changed(change({ resynced: true }));
    expect([displayed(b), b.session.synced.get()]).toEqual([[], false]);
    expect(b.session.stored(POLL)?.superseded).toBe(true);
  });

  it("anAnswerWhoseDigestResolvesAfterTheCloseWritesNothing", async () => {
    const b = await bench();
    await b.session.changed(page(STREAM));
    // Offline, the answer goes to the outbox, whose entry waits for the digest of the version shown.
    const answering = b.session.flow.answer(show(sample(POLL)), "1", null, "screen");
    const draftsEnded = vi.spyOn(DraftStore.prototype, "end");
    void b.session.close();
    expect(await answering).toEqual({ type: "refused", line: "This device was revoked." });
    // What the marks and the time log are asked after the close is refused
    // by the stores themselves: the mark stands in memory alone. A draft
    // typed after it never reaches its store, since the closed flow keeps
    // none; so the session's ending of the drafts' store is held on the
    // store itself, which the close ended once and which then refuses a write
    // before it asks anything of the database (pre-flight ruling 8).
    await b.session.markOpened(POLL);
    b.session.flow.keepTyping("Rename only", sample(POLL), "reply");
    b.session.timing.opened(sample(POLL));
    await b.session.timing.closed(POLL, "left", null, null).catch(() => undefined);
    await expect(b.session.timing.swipeAnswered(sample(POLL), "1", true)).rejects.toThrow("ended");
    expect(draftsEnded).toHaveBeenCalledTimes(1);
    const sessionsDrafts = draftsEnded.mock.contexts[0] as DraftStore;
    await expect(sessionsDrafts.set(POLL, "Rename only", { positron: false })).rejects.toThrow("ended");
    await expect(sessionsDrafts.set(POLL, null, { positron: false })).rejects.toThrow("ended");
    draftsEnded.mockRestore();
    await settle();
    for (const name of ["outbox", "marks", "drafts", "timing"]) expect(await recordsOf(b.db, name), name).toEqual([]);
    expect(b.f.requests).toEqual([]);
  });
});

describe("the chats of a pairing: the plan's own cases", () => {
  // Review Focus 5. The plan's text reads `shows` false after a bare
  // `purge()`. Whether Positron text may be shown is one rule with
  // `holdsText`, the page visible and no idle purge since John's last input
  // (the pre-flight's entry for this task), which a bare purge of a visible
  // page does not turn. So the case purges as the plan has it, for what the
  // models keep, and then hides the page, which is the purge that turns the
  // cell. The Undo of the accepted send is this case's own step: it puts
  // the text back, so that the composer holds it at the purge, as the plan's
  // last lines expect.
  it("noStoreHoldsAPositronChatsTextOrDraftAfterEveryFlowOfThisPlan", async () => {
    const b = await bench();
    await live(b);
    // The sync brings archive-migrate's chat as a Positron chat, withheld, and ingest-worker-3's personal chat.
    const archive = item("chat-handover", { positron: true, seq: 1013 });
    b.f.on("GET", wholeOf(ARCHIVE), { status: 200, json: { item: archive } });
    b.f.on("GET", chatOf(ARCHIVE), chatPage(rawMessagesOf(ARCHIVE)));
    b.f.on("GET", chatOf(TALK), chatPage(rawMessagesOf(TALK)));
    await cached(b, 1009, sample(TALK));
    await cached(b, 1013, archive);
    await b.session.changed(page([sample(TALK), withheldForm(archive)]));

    // Live: the Positron chat opens, and its text is read into memory.
    const model = await opened(b, b.session.stored(ARCHIVE)!);
    expect(view(model)).toMatchObject({ positron: true, listed: true, title: "archive-migrate" });
    expect(listed(model)).toEqual(["m-2001", "m-2002", JOHNS_HELD, "m-2004"]);
    model.typed("half a thought about lane seven");
    // A send offline: it stays in the composer.
    b.session.connectionChanged("backoff", CONNECTION);
    await model.send(tapOn(model));
    expect([view(model).draft, view(model).line]).toEqual(["half a thought about lane seven", NOT_SENT]);
    // A send live, accepted: its echo is listed. The Undo of its hold puts the text back into the composer.
    b.session.connectionChanged("live", CONNECTION);
    b.f.on("POST", chatOf(ARCHIVE), accepted(H, "message", ARCHIVE));
    await model.send(tapOn(model));
    expect(bodiesTo(b.f, chatOf(ARCHIVE))).toMatchObject([{ text: "half a thought about lane seven", shown_message_id: "m-2004" }]);
    expect(view(model).entries.at(-1)).toMatchObject({ type: "message", message: { from: "john", text: "half a thought about lane seven",
      delivery: { state: "in_hold" } } });
    expect(view(model).draft).toBe("");
    b.f.on("DELETE", holdOf(H), cancelled(H, "message", ARCHIVE));
    expect(await b.session.flow.undo()).toEqual({ type: "undone" });
    expect([view(model).draft, listed(model)]).toEqual(["half a thought about lane seven", ["m-2001", "m-2002", JOHNS_HELD, "m-2004"]]);
    // A withheld message of the chat comes by the stream: the messages are read again.
    const news: ChatMessage = { ...messagesOf(ARCHIVE)[3]!, message_id: "m-2005", seq: 2005, text: null, ask: null, withheld: true };
    await b.session.changed(change({ messages: [news] }));
    await settle();
    expect(readsOf(b, ARCHIVE)).toBe(2);
    // Send again under John's held message.
    b.f.on("POST", resendOf(ARCHIVE, JOHNS_HELD), accepted(H2, "message", ARCHIVE));
    await model.resend(JOHNS_HELD, tapOn(model));
    expect(bodiesTo(b.f, resendOf(ARCHIVE, JOHNS_HELD))).toMatchObject([{ hold_ms: 3000, shown_message_id: "m-2004" }]);

    // The personal chat: a message queued offline, and a draft typed.
    const talk = await opened(b, b.session.stored(TALK)!);
    b.session.connectionChanged("backoff", CONNECTION);
    talk.typed("PERSONAL WAITING WORDS");
    await talk.send(tapOn(talk));
    expect([view(talk).draft, view(talk).line]).toEqual(["", QUEUED]);
    talk.typed("a personal draft about day segments");
    await settle();
    const before = await everyStore(b);
    expect(before.get("outbox")).toContain("PERSONAL WAITING WORDS");
    expect(before.get("drafts")).toContain("a personal draft about day segments");
    // A frame brings that chat as a Positron chat: the cache's write takes its draft and its waiting message out of the stores.
    const turned = sample(TALK, { positron: true, seq: 1014, rev: 2 });
    b.f.on("GET", wholeOf(TALK), { status: 200, json: { item: turned } });
    await cached(b, 1014, turned);
    await b.session.changed(frame(withheldForm(turned)));
    await settle();
    // The model, still open, has the words back in its composer, before the draft, in memory.
    expect(view(talk)).toMatchObject({ positron: true, draft: "PERSONAL WAITING WORDS\na personal draft about day segments", line: NOT_SENT });
    // hera is heard again, and nothing of the chat is sent.
    b.session.connectionChanged("live", CONNECTION);
    await settle();
    expect(sentTo(b.f, "POST", chatOf(TALK))).toEqual([]);

    // Every record of every one of the nine stores, as JSON: no word of the Positron chat, of John's for it, or of the chat that turned.
    const kept = await everyStore(b);
    for (const [name, text] of kept) {
      for (const word of ["archive-migrate", "41 GB", "checksum", "lane seven", "Migrate tonight", "PERSONAL WAITING WORDS", "a personal draft about day segments"])
        expect(text, name + " holds " + word).not.toContain(word);
    }
    expect([JSON.parse(kept.get("drafts")!), JSON.parse(kept.get("outbox")!)]).toEqual([[], []]);
    // Nothing is kept of where John's reading stands in either chat, not even a seq (J226): the store of the marks is empty.
    expect([await keysOf(b.db, "marks"), JSON.parse(kept.get("marks")!)]).toEqual([[], []]);

    // The purge: what hera served goes, and John's own words stay, in memory.
    const reads = readsOf(b, ARCHIVE);
    b.session.purge();
    expect(view(model)).toMatchObject({ entries: [], listed: false, title: "Positron item", draft: "half a thought about lane seven" });
    expect(view(talk)).toMatchObject({ entries: [], listed: false, draft: "PERSONAL WAITING WORDS\na personal draft about day segments" });
    // A hidden page may show no Positron text; visible again it may, and the messages are read again.
    b.session.setVisible(false);
    expect(b.session.shows.get()).toBe(false);
    await settle();
    expect(readsOf(b, ARCHIVE)).toBe(reads);
    b.session.setVisible(true);
    expect(b.session.shows.get()).toBe(true);
    await settle();
    expect(readsOf(b, ARCHIVE)).toBe(reads + 1);
    expect(view(model)).toMatchObject({ listed: true, title: "archive-migrate", draft: "half a thought about lane seven" });
    expect((await everyStore(b)).get("drafts")).toBe("[]");
  });

  it("eachChatHasOneModelKeptWhileAScreenOrAHoldNeedsIt", async () => {
    const b = await following();
    b.f.on("GET", chatOf(TALK), fixturePage());
    const chat = sample(TALK);
    // Two screens take the one model; one of them closes, and it stays.
    const model = await opened(b, chat);
    expect(b.session.openChat(chat)).toBe(model);
    b.session.closeChat(TALK);
    expect(b.session.chatModel(TALK)).toBe(model);
    // The other closes with a message in its hold: the model stays.
    b.f.on("POST", chatOf(TALK), accepted(H, "message", TALK));
    model.typed("Migrate it.");
    await model.send(tapOn(model));
    expect([b.session.flow.strip.get()?.text, view(model).draft]).toEqual([TO_WORKER, ""]);
    b.session.closeChat(TALK);
    expect(b.session.chatModel(TALK)).toBe(model);
    // An Undo given meanwhile puts the text into that model's composer.
    b.f.on("DELETE", holdOf(H), cancelled(H, "message", TALK));
    expect(await b.session.flow.undo()).toEqual({ type: "undone" });
    expect(view(model).draft).toBe("Migrate it.");
    expect(b.session.chatModel(TALK)).toBe(model);
    // The hold's end in a change: the model goes, and its composer's text is the chat's stored draft.
    await b.session.changed(change({ holds: [hold(H, "message", TALK, "cancelled")] }));
    expect(b.session.chatModel(TALK)).toBeNull();
    await settle();
    expect(await new DraftStore(b.db).get(TALK)).toBe("Migrate it.");
    // The model that went takes nothing more, and the chat opened again has a new one, with that draft.
    model.typed("x");
    expect(view(model).draft).toBe("Migrate it.");
    const again = await opened(b, chat);
    expect([again === model, view(again).draft]).toEqual([false, "Migrate it."]);
  });

  it("aChangeHandsEachOpenChatItsOwnMessagesAndEveryChatHearsHera", async () => {
    const b = await bench();
    await live(b);
    const archive = item("chat-handover", { seq: 1013 });
    await b.session.changed(page([...STREAM, archive]));
    b.f.on("GET", chatOf(TALK), fixturePage());
    b.f.on("GET", chatOf(ARCHIVE), chatPage(rawMessagesOf(ARCHIVE)));
    const first = await opened(b, sample(TALK)), second = await opened(b, archive);
    // Both show an offline line: a Send again of each found hera out of reach.
    b.session.connectionChanged("backoff", CONNECTION);
    await first.resend(FIXTURE_MESSAGES[1]!, tapOn(first));
    await second.resend(JOHNS_HELD, tapOn(second));
    expect([view(first).line, view(second).line]).toEqual([OFFLINE_SINCE, OFFLINE_SINCE]);
    // A change with one message of the first: the first lists it, both lines are gone, and the second was handed nothing.
    const handed = vi.spyOn(second, "changed");
    await b.session.changed(change({ messages: [ARCHIVE_MIGRATED] }));
    expect(listed(first)).toEqual([...FIXTURE_MESSAGES, "m-2000"]);
    expect([view(first).line, view(second).line]).toEqual([null, null]);
    expect(handed).not.toHaveBeenCalled();
    await settle();
    expect([readsOf(b, TALK), readsOf(b, ARCHIVE), listed(second)]).toEqual([1, 1, ["m-2001", "m-2002", JOHNS_HELD, "m-2004"]]);
    // A change of a resync: both read their messages again.
    await b.session.changed(change({ resynced: true, items: [TALK, ARCHIVE], snapshots: [sample(TALK), archive] }));
    await settle();
    expect([readsOf(b, TALK), readsOf(b, ARCHIVE)]).toEqual([2, 2]);
    expect(handed).toHaveBeenCalledTimes(1);
    expect(handed).toHaveBeenCalledWith({ messages: [], resynced: true });
    // A change with a message of each: each is handed its own chat's alone.
    const own = vi.spyOn(first, "changed");
    const note = noteOf(TALK), edited: ChatMessage = { ...messagesOf(ARCHIVE)[3]!, rev: 2 };
    await b.session.changed(change({ messages: [note, edited] }));
    expect(own.mock.calls).toEqual([[{ messages: [note], resynced: false }]]);
    expect(handed).toHaveBeenLastCalledWith({ messages: [edited], resynced: false });
  });

  it("chatOnAnItemCorrectsItsFullSwipeWithinTenMinutes", async () => {
    // A full-swipe answer to the poll, and Chat opened on it `afterMs` later: whether the log marks the answer as corrected.
    const correctedAfter = async (afterMs: number): Promise<boolean[]> => {
      const b = await following();
      b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
      expect(await b.session.swipeAnswer(show(sample(POLL)), "1", true)).toEqual({ type: "held", holdId: H });
      await b.clock.advance(afterMs);
      await b.session.chatOpenedOn(POLL);
      return (await logged(b)).map((record) => record.corrected);
    };
    expect(await correctedAfter(0)).toEqual([true]);
    expect(await correctedAfter(600_000)).toEqual([true]);
    expect(await correctedAfter(601_000)).toEqual([false]);
  });
});

describe("the chats of a pairing: this client's own", () => {
  // The pre-flight's D29: one function for the strip's Undo, Z and a message's Undo on a chat's screen.
  it("anUndoInAChatTakesTheScreenBackOnlyForTheHeldChatThatPushedIt", async () => {
    const b = await following();
    b.f.on("POST", readOf(POLL), accepted(H, "read", POLL));
    b.f.on("DELETE", holdOf(H), cancelled(H, "read", POLL));
    const pushed = { itemId: POLL, chatId: TALK };
    const write = async (): Promise<void> => {
      expect(await b.session.flow.write({ type: "read" }, show(sample(POLL)))).toEqual({ type: "held", holdId: H });
      expect(b.session.flow.strip.get()).toMatchObject({ target: POLL, undoable: true });
    };
    // No chat was pushed over the item's screen: the Undo is made, and the screen stays.
    await write();
    expect(await b.session.undoInChat(TALK, true)).toBe(false);
    expect(deletes(b.f)).toEqual([holdOf(H)]);
    // No item's screen lies beneath the chat: the screen stays, and what was pushed is kept.
    b.session.heldChatPushed.set(pushed);
    await write();
    expect(await b.session.undoInChat(TALK, false)).toBe(false);
    expect(b.session.heldChatPushed.get()).toBe(pushed);
    // The Undo of the write to the item the chat was pushed over: back to the item, and nothing is pushed any more.
    await write();
    expect(await b.session.undoInChat(TALK, true)).toBe(true);
    expect([b.session.heldChatPushed.get(), deletes(b.f).length]).toEqual([null, 3]);
    // Nothing to undo: nothing is asked of hera, and the screen stays.
    b.session.heldChatPushed.set(pushed);
    expect(await b.session.undoInChat(TALK, true)).toBe(false);
    expect([b.session.heldChatPushed.get(), deletes(b.f).length]).toEqual([pushed, 3]);
  });

  // The Undo of a message of the chat itself leaves the screen where it is, whatever was pushed (escapeAction.ts).
  it("anUndoOfTheChatsOwnMessageStaysInTheChat", async () => {
    const b = await following();
    b.f.on("GET", chatOf(TALK), fixturePage());
    b.f.on("POST", chatOf(TALK), accepted(H, "message", TALK));
    b.f.on("DELETE", holdOf(H), cancelled(H, "message", TALK));
    const model = await opened(b, sample(TALK));
    const pushed = { itemId: POLL, chatId: TALK };
    b.session.heldChatPushed.set(pushed);
    model.typed("Migrate it.");
    await model.send(tapOn(model));
    expect(await b.session.undoInChat(TALK, true)).toBe(false);
    expect([view(model).draft, b.session.heldChatPushed.get()]).toEqual(["Migrate it.", pushed]);
  });

  // The pre-flight's D13: the line of a call that got no answer is the connection's, whatever the engine's state.
  it("theOfflineLineIsTheConnectionsAndNeverReadsLive", async () => {
    const b = await bench();
    expect(b.session.offlineLine()).toBe("Offline");
    b.session.connectionChanged("live", CONNECTION);
    expect(b.session.offlineLine()).toBe(OFFLINE_SINCE);
    b.session.connectionChanged("backoff", { ...CONNECTION, refusalLine: "Answers paused on hera." });
    expect(b.session.offlineLine()).toBe("Answers paused on hera.");
    b.session.connectionChanged("backoff", { ...CONNECTION, fault: "store" });
    expect(b.session.offlineLine()).toBe("Store could not be read.");
    b.session.connectionChanged("backoff", { ...CONNECTION, refusalLine: "x", clockOff: true });
    expect(b.session.offlineLine()).toBe("This device's clock differs from hera's by more than a minute.");
  });

  // The pre-flight's D20: at the flush the flow asks the session, which
  // holds the chat as Positron by its newest snapshot, in the stream or out
  // of it, whatever the cache's record says: here the window's own cache
  // write was not made, so nothing swept the outbox.
  it("aMessageOfAChatTheSessionHoldsAsPositronIsNeverSentFromTheOutbox", async () => {
    const b = await bench({ prepare: waitingMessage(sample(TALK), "Migrate it.", T0 - 5_000) });
    b.session.setVisible(true);
    await b.session.changed(page([withheldForm(sample(TALK, { positron: true }))]));
    b.session.connectionChanged("live", CONNECTION);
    await settle();
    expect(b.f.requests.filter((request) => request.path !== PRESENCE)).toEqual([]);
    expect(await recordsOf(b.db, "outbox")).toEqual([]);
    expect(b.session.flow.strip.get()).toMatchObject({ text: NOT_SENT, undoable: false });
    expect(b.session.flow.takeTextsBack(TALK).map((back) => back.text)).toEqual(["Migrate it."]);
    expect(await new DraftStore(b.db).get(TALK)).toBeNull();
  });

  // The design, 7.5: an older message returns to its composer. Each flush
  // of the session's begins with the move of the messages past their 600 s,
  // at the page's time, and the flush follows it.
  it("eachFlushBeginsWithTheMoveOfTheExpiredMessages", async () => {
    const b = await bench();
    const flow = b.session.flow, order: string[] = [];
    const move = flow.moveExpiredMessages.bind(flow), flush = flow.flush.bind(flow);
    vi.spyOn(flow, "moveExpiredMessages").mockImplementation((nowMs) => {
      order.push("move at " + String(nowMs - T0));
      return move(nowMs);
    });
    vi.spyOn(flow, "flush").mockImplementation(() => {
      order.push("flush");
      return flush();
    });
    await live(b);
    expect(order).toEqual(["move at 0", "flush"]);
    await b.clock.advance(1_000);
    await b.session.changed(page(STREAM));
    await settle();
    expect(order).toEqual(["move at 0", "flush", "move at 1000", "flush"]);
  });

  // The design, section 8, as J208 turned it: ten idle minutes of a page on screen are no purge. A Positron chat that a screen shows keeps
  // what hera served of it, is read no second time for his input, and `shows` tells nothing. Hidden, its text goes; shown again, it is read.
  it("tenIdleMinutesLeaveAPositronChatItsTextAndAHiddenPageDropsIt", async () => {
    const b = await bench();
    await live(b);
    const archive = item("chat-handover", { positron: true, seq: 1013 });
    b.f.on("GET", wholeOf(ARCHIVE), { status: 200, json: { item: archive } });
    b.f.on("GET", chatOf(ARCHIVE), chatPage(rawMessagesOf(ARCHIVE)));
    await b.session.changed(page([withheldForm(archive)]));
    const model = await opened(b, b.session.stored(ARCHIVE)!);
    expect([b.session.shows.get(), view(model).listed]).toEqual([true, true]);
    const shown: boolean[] = [];
    b.session.shows.subscribe((shows) => shown.push(shows));
    await b.clock.advance(600_000);
    b.session.tick(b.clock.now());
    await settle();
    expect([b.session.shows.get(), view(model).listed, view(model).title, readsOf(b, ARCHIVE)]).toEqual([true, true, "archive-migrate", 1]);
    b.session.inputNoted();
    await settle();
    expect([readsOf(b, ARCHIVE), view(model).listed, view(model).title, shown]).toEqual([1, true, "archive-migrate", []]);
    // Hidden: the text goes. Shown again: the chat is read again, and the cell told each turn once.
    b.session.setVisible(false);
    expect([b.session.shows.get(), view(model).listed, view(model).title]).toEqual([false, false, "Positron item"]);
    await settle();
    expect(readsOf(b, ARCHIVE)).toBe(1);
    b.session.setVisible(true);
    await settle();
    expect([readsOf(b, ARCHIVE), view(model).listed, view(model).title, shown]).toEqual([2, true, "archive-migrate", [false, true]]);
  });

  // Only a chat a screen shows is read again once Positron text may be shown: a model kept for its hold alone reads nothing.
  it("aPositronChatNoScreenShowsIsNotReadAgain", async () => {
    const b = await bench();
    await live(b);
    const archive = item("chat-handover", { positron: true, seq: 1013 });
    b.f.on("GET", wholeOf(ARCHIVE), { status: 200, json: { item: archive } });
    b.f.on("GET", chatOf(ARCHIVE), chatPage(rawMessagesOf(ARCHIVE)));
    b.f.on("POST", chatOf(ARCHIVE), accepted(H, "message", ARCHIVE, { due_at: "2026-11-07T22:30:05.000Z" }));
    await b.session.changed(page([withheldForm(archive)]));
    const model = await opened(b, b.session.stored(ARCHIVE)!);
    model.typed("Skip them.");
    await model.send(tapOn(model));
    b.session.closeChat(ARCHIVE);
    expect(b.session.chatModel(ARCHIVE)).toBe(model);
    b.session.setVisible(false);
    b.session.setVisible(true);
    await settle();
    expect([readsOf(b, ARCHIVE), view(model).listed]).toEqual([1, false]);
  });

  // The pre-flight's D25: what a listener of one chat's view throws keeps no other chat from the change, and is told as the page's fault.
  it("aChatWhoseListenerThrowsKeepsNoOtherChatFromTheChange", async () => {
    const b = await bench();
    await live(b);
    const archive = item("chat-handover", { seq: 1013 });
    await b.session.changed(page([...STREAM, archive]));
    b.f.on("GET", chatOf(TALK), fixturePage());
    b.f.on("GET", chatOf(ARCHIVE), chatPage(rawMessagesOf(ARCHIVE).slice(0, 3)));
    const first = await opened(b, sample(TALK)), second = await opened(b, archive);
    const thrown = new Error("a listener of the page's own");
    first.view.subscribe(() => {
      throw thrown;
    });
    await b.session.changed(change({ messages: [ARCHIVE_MIGRATED, messagesOf(ARCHIVE)[3]!] }));
    expect([listed(first).at(-1), listed(second).at(-1), b.faults]).toEqual(["m-2000", "m-2004", [thrown]]);
  });

  // A change that names a chat as one whose latest word could not be read is handed to its model (D25): the chat needs the pane.
  it("aChatWhoseLatestWordCouldNotBeReadIsHandedTheChange", async () => {
    const b = await following();
    b.f.on("GET", chatOf(TALK), fixturePage());
    const model = await opened(b, sample(TALK));
    expect(view(model).bottom.type).toBe("doneForNow");
    const handed = vi.spyOn(model, "changed");
    await b.session.changed(change({ items: [TALK], unread: [TALK] }));
    expect(view(model).bottom).toEqual({ type: "needsPane", reason: "Answer at the terminal." });
    expect(handed.mock.calls).toEqual([[{ messages: [], resynced: false }]]);
  });

  // John's item of 2026-11-30: the session keeps one record of the refusals that do not end by themselves, for all its
  // chats: what hera's health says of the kill switch stands in a chat's composer before any send, a refusal learned in
  // one chat is every chat's, and hera heard anew lets go of what was learned.
  it("theChatsShareOneRecordOfWhatStandsAgainstTheirSends", async () => {
    const b = await following();
    b.f.on("GET", chatOf(TALK), fixturePage());
    const model = await opened(b, sample(TALK));
    expect(view(model).standing).toBeNull();
    // The kill switch, read from the health of a change: said at once, in the page's own words.
    const killed = { ...HEALTH, writes: { enabled: false, kill_switch: true, breaker: { tripped: false, since: null, cause: null }, paused: [] } };
    await b.session.changed(change({ health: killed }));
    expect(view(model).standing).toBe("Answers paused on hera");
    await b.session.changed(change({ health: HEALTH }));
    expect(view(model).standing).toBeNull();
    // A send hera refuses for its paused path: the reason stands in this chat, and is forgotten once hera is heard anew.
    const reason = "Answers paused on " + (sample(TALK).chat?.route ?? "") + " until you approve the refresh.";
    b.f.on("POST", chatOf(TALK), { status: 503, json: { error: { code: "router_drift", reason, args: { path: sample(TALK).chat?.route ?? "" }, retry_after_s: null } } });
    model.typed("Skip them.");
    await b.clock.advance(SETTLE_MS);
    await model.send(tapOn(model));
    await b.clock.advance(SETTLE_MS);
    expect([view(model).standing, view(model).line, view(model).draft]).toEqual([reason, null, "Skip them."]);
    b.session.connectionChanged("backoff", CONNECTION);
    expect(view(model).standing).toBe(reason);
    b.session.connectionChanged("live", CONNECTION);
    expect(view(model).standing).toBeNull();
  });

  it("aSessionThatClosesClosesEveryChatAndOpensNoneAfterwards", async () => {
    const b = await following();
    b.f.on("GET", chatOf(TALK), fixturePage());
    const model = await opened(b, sample(TALK));
    await b.session.close();
    expect(b.session.chatModel(TALK)).toBeNull();
    model.typed("x");
    expect(view(model).draft).toBe("");
    // A screen that asks afterwards is given a model that takes nothing, and none is kept.
    const late = b.session.openChat(sample(TALK));
    late.typed("x");
    expect([late === model, view(late).draft, b.session.chatModel(TALK)]).toEqual([false, "", null]);
    expect(await b.session.startChat("7e8f9a0b-1794020000")).toEqual({ chatId: null, line: "This device was revoked." });
  });

  // The fix wave's W6: a model the session kept is drawn by another screen,
  // where that screen's controls stood, so the bottom's wait begins anew as
  // the model is handed over (the pre-flight's D4 and Q16: the first drawing
  // included). The wait is stated on Done for now: a chip is also held by
  // the hold of John's message (W3).
  it("aModelTakenAgainWhileItsHoldIsPendingWaitsAnew", async () => {
    const b = await following();
    b.f.on("GET", chatOf(TALK), fixturePage());
    b.f.on("POST", chatOf(TALK), accepted(H, "message", TALK));
    b.f.on("POST", doneOf(TALK), accepted(H2, "done", TALK));
    const chat = sample(TALK);
    const model = await opened(b, chat);
    model.typed("Migrate it.");
    await model.send(tapOn(model));
    b.session.closeChat(TALK);
    await b.clock.advance(SETTLE_MS + 700);
    expect([model.pendingHolds, view(model).waits], "the hold is pending, and the send's own wait is long over").toEqual([1, false]);
    expect(b.session.openChat(chat)).toBe(model);
    expect(view(model).waits, "the first drawing on the new screen reads the wait").toBe(true);
    await model.leave();
    await b.clock.advance(SETTLE_MS - 1);
    await model.leave();
    expect(sentTo(b.f, "POST", doneOf(TALK)), "nothing is written inside the wait").toHaveLength(0);
    await b.clock.advance(1);
    expect(view(model).waits).toBe(false);
    await model.leave();
    expect(sentTo(b.f, "POST", doneOf(TALK))).toHaveLength(1);
  });

  // A model whose hold has settled stays kept until the next change lets it go (`closeChat`): it too is handed on waiting.
  it("aModelTakenAgainAfterItsHoldSettledButBeforeAnyChangeWaitsAnew", async () => {
    const b = await following();
    b.f.on("GET", chatOf(TALK), fixturePage());
    b.f.on("POST", chatOf(TALK), accepted(H, "message", TALK));
    b.f.on("POST", doneOf(TALK), accepted(H2, "done", TALK));
    const chat = sample(TALK);
    const model = await opened(b, chat);
    model.typed("Migrate it.");
    await model.send(tapOn(model));
    b.session.closeChat(TALK);
    await b.clock.advance(4_000);
    expect([model.pendingHolds, b.session.chatModel(TALK) === model, view(model).waits], "no hold is pending, and no change has let the model go")
      .toEqual([0, true, false]);
    expect(b.session.openChat(chat)).toBe(model);
    expect(view(model).waits).toBe(true);
    await model.leave();
    expect(sentTo(b.f, "POST", doneOf(TALK))).toHaveLength(0);
    await b.clock.advance(SETTLE_MS);
    await model.leave();
    expect(sentTo(b.f, "POST", doneOf(TALK))).toHaveLength(1);
  });

  // Two screens at once on the one model: the second's first drawing is a move for both (W2's Q8b).
  it("aSecondScreenOnAModelBeginsTheWaitForBoth", async () => {
    const b = await following();
    b.f.on("GET", chatOf(TALK), fixturePage());
    b.f.on("POST", doneOf(TALK), accepted(H2, "done", TALK));
    const chat = sample(TALK);
    const model = await opened(b, chat);
    await b.clock.advance(SETTLE_MS);
    expect(view(model).waits).toBe(false);
    const waits: boolean[] = [];
    model.view.subscribe((shown) => waits.push(shown.waits));
    expect(b.session.openChat(chat)).toBe(model);
    expect([view(model).waits, waits.at(-1)], "the screen that held the model is told too").toEqual([true, true]);
    await model.leave();
    expect(sentTo(b.f, "POST", doneOf(TALK))).toHaveLength(0);
    await b.clock.advance(SETTLE_MS);
    expect(waits.at(-1)).toBe(false);
    await model.leave();
    expect(sentTo(b.f, "POST", doneOf(TALK))).toHaveLength(1);
  });

  // The fix wave's W13 (C1.6; the pre-flight's D2): a Positron chat's model
  // lets go of everything as it is closed. The session keeps a model only
  // while a screen or a pending hold needs it, and a hold is pending by the
  // page's clock alone; the flow goes on tracking the hold until hera's
  // event says how it ended, and its Undo holds the model. So a model the
  // session closed after the hold's time, while hera is not heard, is still
  // reached by the flow, and no purge reaches it: what hera served of the
  // chat, and John's words for it, must be gone from it already.
  it("aClosedPositronChatsModelTheFlowStillReachesKeepsNothingThroughAPurge", async () => {
    const b = await bench();
    await live(b);
    const archive = item("chat-handover", { positron: true, seq: 1013 });
    b.f.on("GET", wholeOf(ARCHIVE), { status: 200, json: { item: archive } });
    b.f.on("GET", chatOf(ARCHIVE), chatPage(rawMessagesOf(ARCHIVE)));
    b.f.on("POST", chatOf(ARCHIVE), accepted(H, "message", ARCHIVE));
    await b.session.changed(page([withheldForm(archive)]));
    const model = await opened(b, b.session.stored(ARCHIVE)!);
    model.typed("Skip them.");
    await model.send(tapOn(model));
    model.typed("a half thought");
    expect([model.pendingHolds, view(model).listed, view(model).title, view(model).draft]).toEqual([1, true, "archive-migrate", "a half thought"]);
    expect(view(model).entries.length).toBeGreaterThan(0);
    // The connection goes, so that no event of the hold's end is heard; its time passes, and John goes back to the stream.
    b.session.connectionChanged("backoff", CONNECTION);
    await b.clock.advance(60_000);
    expect(model.pendingHolds).toBe(0);
    b.session.closeChat(ARCHIVE);
    expect(b.session.chatModel(ARCHIVE), "the session keeps the model no longer").toBeNull();
    expect([...b.session.flow.itemsToWatch], "the flow still tracks the hold, whose Undo holds the model").toEqual([ARCHIVE]);
    // The phone is pocketed: the purge loops over the models the session keeps, and this one is not among them.
    b.session.setVisible(false);
    expect(view(model)).toMatchObject({ entries: [], listed: false, more: false, title: "Positron item", draft: "", quickReplies: [],
      liveLine: null, prompt: null, line: null, waits: false, sendWaits: false });
    expect([model.chat.withheld, model.chat.positron, model.chat.asker.title]).toEqual([true, true, null]);
    expect(b.faults).toEqual([]);
  });

  // close() now tells the listeners of a Positron chat's view, so the
  // session runs it guarded (W13): a listener that throws there must not
  // unwind the session's close part-way, nor the letting go of a chat whose
  // last screen closed, and is told as the page's fault.
  it("aListenerThatThrowsAtAClosedModelsViewDoesNotUnwindTheSessionsClose", async () => {
    const b = await bench();
    await live(b);
    const archive = item("chat-handover", { positron: true, seq: 1013 });
    b.f.on("GET", wholeOf(ARCHIVE), { status: 200, json: { item: archive } });
    b.f.on("GET", chatOf(ARCHIVE), chatPage(rawMessagesOf(ARCHIVE)));
    b.f.on("GET", chatOf(TALK), fixturePage());
    await b.session.changed(page([...STREAM, withheldForm(archive)]));
    const thrown = new Error("a listener of the page's own");
    // A chat whose last screen closes: its model is let go, and closed.
    const first = await opened(b, b.session.stored(ARCHIVE)!);
    first.view.subscribe(() => {
      throw thrown;
    });
    expect(() => b.session.closeChat(ARCHIVE)).not.toThrow();
    expect([b.session.chatModel(ARCHIVE), view(first).listed, b.faults]).toEqual([null, false, [thrown]]);
    // The session's own close: the Positron chat's model throws, and the other chat is closed and everything after it is done all the same.
    const second = await opened(b, b.session.stored(ARCHIVE)!), other = await opened(b, sample(TALK));
    second.view.subscribe(() => {
      throw thrown;
    });
    other.typed("kept");
    await settle();
    await b.session.close();
    expect(b.faults).toEqual([thrown, thrown]);
    expect([view(second).listed, view(second).title, b.session.chatModel(TALK), b.session.flow.closed]).toEqual([false, "Positron item", null, true]);
    // The other chat's model is closed, and the store of drafts takes no further write.
    other.typed("after the close");
    expect(view(other).draft).toBe("kept");
    await expect(new DraftStore(b.db).get(TALK)).resolves.toBe("kept");
    await expect(b.session.startChat("7e8f9a0b-1794020000")).resolves.toEqual({ chatId: null, line: "This device was revoked." });
  });

  // The fix wave's W14 (the minor m19; W2's R7 in its manner): the chats
  // are told of a change in a `finally` of the steps that follow the taking
  // of its snapshots, so that a listener that throws in one of those steps
  // leaves no model holding as personal a chat the session already holds as
  // Positron's. The change still fails for whoever handed it in.
  it("theChatsAreToldOfAChangeThoughAStepBeforeThemThrew", async () => {
    const b = await bench();
    await live(b);
    b.f.on("GET", chatOf(TALK), fixturePage());
    const model = await opened(b, sample(TALK));
    model.typed("a thought");
    await settle();
    expect([view(model).positron, view(model).listed, await new DraftStore(b.db).get(TALK)]).toEqual([false, true, "a thought"]);
    // A listener of the session's own cell, told before the chats are: the first page that reaches hera's head moves `synced`.
    const thrown = new Error("a listener of the page's own");
    expect(b.session.synced.get()).toBe(false);
    b.session.synced.subscribe(() => {
      throw thrown;
    });
    // Every change to an item raises its `rev` (C1.1): the model takes the snapshot that is newer than its copy.
    const turned = sample(TALK, { positron: true, rev: sample(TALK).rev + 1 });
    b.f.on("GET", wholeOf(TALK), { status: 200, json: { item: turned } });
    await expect(b.session.changed(page([...STREAM.filter((one) => one.id !== TALK), withheldForm(turned)]))).rejects.toBe(thrown);
    expect(b.session.stored(TALK)?.positron).toBe(true);
    // The model was handed the change all the same: it holds the chat as the Positron chat it is, its composer's text in memory.
    expect([view(model).positron, view(model).navigationTitle, view(model).draft]).toEqual([true, "Positron item", "a thought"]);
    model.typed("a thought about lane seven");
    await settle();
    expect(await recordsOf(b.db, "drafts")).toEqual([]);
    expect([...(await everyStore(b)).values()].join("")).not.toMatch(/lane seven/);
  });

  // A session with archive-migrate's chat as a Positron chat, opened and
  // listed, and John's message `Skip them.` sent in it and held by hera for
  // 3 s under H, whose Undo hera takes: the bench, and the chat's model.
  async function sentInAPositronChat(): Promise<{ b: Bench; model: ChatModel }> {
    const b = await bench();
    await live(b);
    const archive = item("chat-handover", { positron: true, seq: 1013 });
    b.f.on("GET", wholeOf(ARCHIVE), { status: 200, json: { item: archive } });
    b.f.on("GET", chatOf(ARCHIVE), chatPage(rawMessagesOf(ARCHIVE)));
    b.f.on("POST", chatOf(ARCHIVE), accepted(H, "message", ARCHIVE));
    b.f.on("DELETE", holdOf(H), cancelled(H, "message", ARCHIVE));
    await b.session.changed(page([withheldForm(archive)]));
    const model = await opened(b, b.session.stored(ARCHIVE)!);
    model.typed("Skip them.");
    await model.send(tapOn(model));
    expect([b.session.flow.strip.get()?.undoable, model.pendingHolds, view(model).draft]).toEqual([true, 1, ""]);
    return { b, model };
  }

  // J47 (John, 2026-11-22; Review Focus 2): the Undo of a message sent in a
  // Positron chat, pressed after the chat's screen closed, loses none of his
  // words. The page keeps them in memory, in no store, and the chat's
  // composer has them when the chat is opened again, once: whether the model
  // that sent the message has gone by then, at the change that brings its
  // hold's end, or is still kept and taken again.
  it("sendCloseUndoAndTheChatOpenedAgainHasItsWords", async () => {
    const { b, model } = await sentInAPositronChat();
    b.session.closeChat(ARCHIVE);
    expect(b.session.chatModel(ARCHIVE), "kept for its hold").toBe(model);
    expect(await b.session.flow.undo()).toEqual({ type: "undone" });
    await settle();
    expect(deletes(b.f)).toEqual([holdOf(H)]);
    // A change of the stream, the hold's end: the model, which no screen holds, goes, and nothing is left in it.
    await b.session.changed(change({ holds: [hold(H, "message", ARCHIVE, "cancelled")] }));
    expect([b.session.chatModel(ARCHIVE), view(model).draft]).toEqual([null, ""]);
    // The chat is opened again: its composer has the words, as every text that was kept for it comes back, and no store holds them.
    const again = await opened(b, b.session.stored(ARCHIVE)!);
    expect([again === model, view(again).draft, view(again).line, view(again).listed]).toEqual([false, "Skip them.", NOT_SENT, true]);
    await settle();
    for (const [name, text] of await everyStore(b)) expect(text, name + " holds John's words").not.toContain("Skip them.");
    expect(await recordsOf(b.db, "drafts")).toEqual([]);
    // They were handed out once. The screen closes with them in its composer, and they go with it (J40): the next opening has none.
    b.session.closeChat(ARCHIVE);
    expect(b.session.chatModel(ARCHIVE)).toBeNull();
    const third = await opened(b, b.session.stored(ARCHIVE)!);
    expect([view(third).draft, view(third).line, b.session.flow.takeTextsBack(ARCHIVE)]).toEqual(["", null, []]);

    // The chat is opened again before any change let the model go: the same model, and its composer has the words once it is read.
    const v = await sentInAPositronChat();
    v.b.session.closeChat(ARCHIVE);
    expect(await v.b.session.flow.undo()).toEqual({ type: "undone" });
    await settle();
    expect([v.b.session.chatModel(ARCHIVE) === v.model, view(v.model).draft], "no screen draws the model: the words are not put into it").toEqual([true, ""]);
    expect(v.b.session.openChat(v.b.session.stored(ARCHIVE)!)).toBe(v.model);
    await v.model.load();
    expect([view(v.model).draft, view(v.model).line, v.b.session.flow.takeTextsBack(ARCHIVE)]).toEqual(["Skip them.", NOT_SENT, []]);
    await settle();
    expect(await recordsOf(v.b.db, "drafts")).toEqual([]);
  });

  // The same, as the screens say it: the item's screen has the chat covered
  // for as long as it has the chat in front (`coverChat`), so a chat's screen
  // always closes under a cover, which ends once the pass has left the chat.
  // The model kept for its hold is no composer from the cover's end on, and
  // the Undo's words are the flow's to keep for the chat's next composer.
  // Under a side screen, which is a cover that stands, the model is the
  // chat's composer still: an Undo pressed there puts the words into it, and
  // the chat's screen has them when the side screen goes.
  it("sendLeaveUndoUnderTheItemsScreensCoverLosesNoWordEither", async () => {
    // The pass leaves the chat inside the hold: the chat's screen closes, then the cover ends.
    const { b, model } = await sentInAPositronChat();
    b.session.coverChat(ARCHIVE, true);
    b.session.closeChat(ARCHIVE);
    b.session.coverChat(ARCHIVE, false);
    expect(b.session.chatModel(ARCHIVE), "kept for its hold").toBe(model);
    expect(await b.session.flow.undo()).toEqual({ type: "undone" });
    await settle();
    expect([b.session.chatModel(ARCHIVE) === model, view(model).draft], "no screen draws the model: the words are not put into it").toEqual([true, ""]);
    await b.session.changed(change({ holds: [hold(H, "message", ARCHIVE, "cancelled")] }));
    expect([b.session.chatModel(ARCHIVE), view(model).draft]).toEqual([null, ""]);
    // The chat is in front again: covered, and its screen's new model has the words, once.
    b.session.coverChat(ARCHIVE, true);
    const again = await opened(b, b.session.stored(ARCHIVE)!);
    expect([again === model, view(again).draft, view(again).line, view(again).listed, b.session.flow.takeTextsBack(ARCHIVE)]).toEqual([false, "Skip them.", NOT_SENT, true, []]);
    await settle();
    for (const [name, text] of await everyStore(b)) expect(text, name + " holds John's words").not.toContain("Skip them.");

    // A side screen comes inside the hold, and the Undo is pressed under it: the cover stands, and the model that was kept has the words.
    const s = await sentInAPositronChat();
    s.b.session.coverChat(ARCHIVE, true);
    s.b.session.closeChat(ARCHIVE);
    expect(await s.b.session.flow.undo()).toEqual({ type: "undone" });
    await settle();
    await s.b.session.changed(change({ holds: [hold(H, "message", ARCHIVE, "cancelled")] }));
    expect([s.b.session.chatModel(ARCHIVE) === s.model, view(s.model).draft, s.b.session.flow.takeTextsBack(ARCHIVE)]).toEqual([true, "Skip them.", []]);
    // The side screen goes: the chat's screen takes that model, words and all, and no store holds them.
    expect(s.b.session.openChat(s.b.session.stored(ARCHIVE)!)).toBe(s.model);
    expect(view(s.model).draft).toBe("Skip them.");
    await settle();
    for (const [name, text] of await everyStore(s.b)) expect(text, name + " holds John's words").not.toContain("Skip them.");
    expect(await recordsOf(s.b.db, "drafts")).toEqual([]);
  });

  // The plan's decision 8, in J47's own words: what the page keeps of an
  // undone message's words is lost at a hidden page and when the pairing
  // ends, as it is at a reload. Nothing is given back after either, and no
  // store ever held the words. Until J208 (John's choice of 2026-12-09,
  // "Never drop it while visible") ten idle minutes of a page on screen
  // took them too: now they stand through any time without input.
  it("theKeptWordsGoAtThePurgeAndAtARevocation", async () => {
    // Words kept for the chat's next composer: the message sent, the screen closed, the Undo, and the hold's end in a change.
    const kept = async (): Promise<Bench> => {
      const { b } = await sentInAPositronChat();
      b.session.closeChat(ARCHIVE);
      expect(await b.session.flow.undo()).toEqual({ type: "undone" });
      await settle();
      await b.session.changed(change({ holds: [hold(H, "message", ARCHIVE, "cancelled")] }));
      expect(b.session.chatModel(ARCHIVE)).toBeNull();
      return b;
    };
    const nothingStored = async (b: Bench): Promise<void> => {
      await settle();
      for (const [name, text] of await everyStore(b)) expect(text, name + " holds John's words").not.toContain("Skip them.");
    };

    // The page is hidden, and shown again.
    const hidden = await kept();
    hidden.session.setVisible(false);
    hidden.session.setVisible(true);
    const afterHide = await opened(hidden, hidden.session.stored(ARCHIVE)!);
    expect([view(afterHide).draft, view(afterHide).line, hidden.session.flow.takeTextsBack(ARCHIVE)]).toEqual(["", null, []]);
    await nothingStored(hidden);

    // Ten idle minutes of a page on screen, and John's next input: the words are there still, and no store holds them.
    const idle = await kept();
    await idle.clock.advance(600_000);
    idle.session.tick(idle.clock.now());
    expect(idle.session.shows.get()).toBe(true);
    idle.session.inputNoted();
    expect(view(await opened(idle, idle.session.stored(ARCHIVE)!)).draft).toBe("Skip them.");
    await nothingStored(idle);

    // The pairing ends: the flow keeps nothing, and the model a screen is given afterwards takes nothing.
    const revoked = await kept();
    await revoked.session.close();
    expect(revoked.session.flow.takeTextsBack(ARCHIVE)).toEqual([]);
    const afterClose = revoked.session.openChat(revoked.session.stored(ARCHIVE) ?? withheldForm(item("chat-handover", { positron: true })));
    await afterClose.load();
    expect(view(afterClose).draft).toBe("");
    await nothingStored(revoked);

    // Without either of them the words are there: the hidden page and the close are what took them.
    const stays = await kept();
    expect(view(await opened(stays, stays.session.stored(ARCHIVE)!)).draft).toBe("Skip them.");
  });

  // W7's fix wave, Task 52 (the coordinator's ruling of 2026-11-25 on Task
  // 20; J52). What the flow keeps of a Positron chat for its next composer
  // is memory of the page alone, as the words in a composer are: a reload
  // would drop it. So the tab's own test for a reload counts it (`loses`:
  // only a tab with nothing to lose reloads by itself), and so does John's
  // own Reload, which asks `Reload and lose the Positron draft?` first
  // (`positronDraftHeld`, `reloadDrops`). Once a purge has taken the words,
  // or the chat's composer has, nothing of the flow's is counted.
  it("theWordsTheFlowKeepsForAPositronChatAreCountedAsWhatAReloadWouldLose", async () => {
    const clean = { route: "stream", overRoot: false, sheetOpen: false } as const;
    const nothing = { ...clean, holdRunning: false, composerHasText: false, outboxEmpty: true };
    const counted = async (b: Bench): Promise<unknown[]> => [await b.session.loses(clean), b.session.positronDraftHeld(), b.session.reloadDrops()];
    // A message sent in a Positron chat, its screen closed inside the hold: nothing is kept yet but the hold, which is running.
    const { b, model } = await sentInAPositronChat();
    b.session.closeChat(ARCHIVE);
    expect(await counted(b)).toEqual([{ ...nothing, holdRunning: true }, false, null]);
    // The Undo, and the hold's end in a change: the model has gone, and the words are the flow's alone. They are counted.
    expect(await b.session.flow.undo()).toEqual({ type: "undone" });
    await settle();
    await b.session.changed(change({ holds: [hold(H, "message", ARCHIVE, "cancelled")] }));
    expect([b.session.chatModel(ARCHIVE), view(model).draft]).toEqual([null, ""]);
    expect(await counted(b)).toEqual([{ ...nothing, composerHasText: true }, true, "positronDraft"]);
    // Asking takes nothing: the chat's next composer has the words, and then they are counted as that composer's.
    const again = await opened(b, b.session.stored(ARCHIVE)!);
    expect([view(again).draft, b.session.flow.takeTextsBack(ARCHIVE)]).toEqual(["Skip them.", []]);
    expect(await counted(b)).toEqual([{ ...nothing, composerHasText: true }, true, "positronDraft"]);
    // The screen closes with them, and they go with it (J40): nothing is left to lose.
    b.session.closeChat(ARCHIVE);
    expect(await counted(b)).toEqual([nothing, false, null]);

    // A purge takes what the flow keeps, and with it what was counted.
    const purged = await sentInAPositronChat();
    purged.b.session.closeChat(ARCHIVE);
    expect(await purged.b.session.flow.undo()).toEqual({ type: "undone" });
    await settle();
    await purged.b.session.changed(change({ holds: [hold(H, "message", ARCHIVE, "cancelled")] }));
    expect(await counted(purged.b)).toEqual([{ ...nothing, composerHasText: true }, true, "positronDraft"]);
    purged.b.session.setVisible(false);
    purged.b.session.setVisible(true);
    expect(await counted(purged.b)).toEqual([nothing, false, null]);

    // A personal chat's undone words are in the store of drafts, which a reload keeps: the flow holds none of them, and nothing is counted.
    const p = await bench();
    await live(p);
    p.f.on("GET", chatOf(TALK), fixturePage());
    p.f.on("POST", chatOf(TALK), accepted(H, "message", TALK));
    p.f.on("DELETE", holdOf(H), cancelled(H, "message", TALK));
    const talk = await opened(p, sample(TALK));
    talk.typed("Keep it greppable.");
    await talk.send(tapOn(talk));
    p.session.closeChat(TALK);
    expect(await p.session.flow.undo()).toEqual({ type: "undone" });
    await settle();
    await p.session.changed(change({ holds: [hold(H, "message", TALK, "cancelled")] }));
    expect([p.session.chatModel(TALK), await new DraftStore(p.db).get(TALK)]).toEqual([null, "Keep it greppable."]);
    expect(await counted(p)).toEqual([nothing, false, null]);
  });
});

// CC-236. John taps one of his own quick replies and leaves its chat, by J, K, Escape or another row, before hera has answered. The session
// keeps the model for the call that is out (`pendingHolds` counts it), and no screen draws it (`undrawn`): hera's refusal came to nobody, her
// question of a steward's control among them, and the reply went with the model at the next change, lost without a word. Now his words are the
// chat's next composer's, and the strip says that the message did not go, naming its chat. The cases leave the chat as its screen does, by
// `closeChat`, with the call held.
describe("a quick reply refused once he has left its chat (CC-236)", () => {
  const REPLY = "Close it out", WHY = "Confirm: close the topic +nix-config.";
  const CONTROL: Scripted = { status: 422, json: { error: { code: "confirm_control", reason: WHY, args: { control: "close", effect: "close the topic +nix-config" },
    retry_after_s: null } } };
  // The model of `chat` with its first drawing's wait over, so that his reply goes at the tap.
  async function settled(b: Bench, chat: Item): Promise<ChatModel> {
    const model = await opened(b, chat);
    await b.clock.advance(SETTLE_MS);
    return model;
  }

  // What the strip says of a message to the chat `id` that did not go, as it came at `b`'s now.
  const said = (b: Bench, id: string, title: string, why: string): Strip => ({ text: "Not sent \u00B7 message \u00B7 " + title + " \u00B7 " + why, undoable: false, tone: "danger",
    target: id, untilMs: null, holdId: null, opens: id, sinceMs: b.clock.now() });

  const PROXY: Scripted = { status: 403, text: "<html><body>403 Forbidden</body></html>" };
  // His reply tapped in the chat of `model`, or `typed` sent from its composer, its call held; then he leaves the chat, which its screen says by
  // closing it, and `meanwhile` is done before `answer` comes.
  async function refusedOnceHeLeft(b: Bench, model: ChatModel, answer: Scripted, meanwhile: () => Promise<unknown> = async () => undefined,
    typed: string | null = null): Promise<void> {
    const id = view(model).id, held = gate(b.f, "POST", chatOf(id), answer);
    if (typed !== null) model.typed(typed);
    const sending = typed === null ? model.sendOwnReply(REPLY, tapOn(model)) : model.send(tapOn(model));
    await until(() => sentTo(b.f, "POST", chatOf(id)).length === 1);
    b.session.closeChat(id);
    expect(b.session.chatModel(id), "kept for the call that is out").toBe(model);
    await meanwhile();
    held.open();
    expect(await sending, "not taken").not.toBe(true);
    await settle();
  }

  it("itsWordsAreTheChatsDraftAndTheStripSaysThatTheMessageDidNotGo", async () => {
    for (const [answer, why] of [[CONTROL, WHY], [refuses(409, "chat_closed", "Chat closed: open it again."), "Chat closed: open it again."],
      [PROXY, "hera refused (403)"]] as const) {
      const b = await following();
      b.f.on("GET", chatOf(TALK), fixturePage());
      const model = await settled(b, sample(TALK));
      await refusedOnceHeLeft(b, model, answer);
      expect(b.session.flow.strip.get(), why).toEqual(said(b, TALK, "ingest-worker-3", why));
      // Nothing is asked of a man who is not there, and nothing more was sent. The model goes at the next change, and the words are kept.
      expect([view(model).prompt, sentTo(b.f, "POST", chatOf(TALK)).length]).toEqual([null, 1]);
      await b.session.changed(change());
      expect(b.session.chatModel(TALK)).toBeNull();
      expect(view(await opened(b, sample(TALK))).draft).toBe(REPLY);
    }
  });

  // A newer write's Undo is never taken from the strip: the line waits, and is said once the strip is free.
  it("theLineWaitsBehindANewerUndo", async () => {
    const b = await following();
    b.f.on("GET", chatOf(TALK), fixturePage());
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    const model = await settled(b, sample(TALK));
    await refusedOnceHeLeft(b, model, CONTROL, () => b.session.flow.answer(show(sample(POLL)), "1", null, "screen"));
    expect([b.session.flow.strip.get()?.undoable, b.session.flow.strip.get()?.target]).toEqual([true, POLL]);
    b.f.on("DELETE", holdOf(H), cancelled(H, "answer", POLL));
    expect(await b.session.flow.undo()).toEqual({ type: "undone" });
    expect(b.session.flow.strip.get()).toEqual(said(b, TALK, "ingest-worker-3", WHY));
  });

  // A Positron chat's model is no composer while no screen draws it, and no store may hold his words: the flow keeps them for the chat's next
  // composer, under their id, and the line names no title once Positron text is purged. A call that got no answer waits in no outbox there
  // either, and is said the same way.
  it("aPositronChatsWordsAreKeptInMemoryForItsNextComposer", async () => {
    for (const [answer, why] of [[CONTROL, WHY], [{ fail: true }, OFFLINE_SINCE]] as const) {
      const b = await bench();
      await live(b);
      const archive = item("chat-handover", { positron: true, seq: 1013 });
      b.f.on("GET", wholeOf(ARCHIVE), { status: 200, json: { item: archive } });
      b.f.on("GET", chatOf(ARCHIVE), chatPage(rawMessagesOf(ARCHIVE)));
      await b.session.changed(page([withheldForm(archive)]));
      const model = await settled(b, b.session.stored(ARCHIVE)!);
      await refusedOnceHeLeft(b, model, answer);
      expect(b.session.flow.strip.get(), why).toEqual(said(b, ARCHIVE, "archive-migrate", why));
      await b.session.changed(change());
      expect(b.session.chatModel(ARCHIVE)).toBeNull();
      const again = await opened(b, b.session.stored(ARCHIVE)!);
      expect([view(again).draft, view(again).line], why).toEqual([REPLY, NOT_SENT]);
      for (const [name, text] of await everyStore(b)) expect(text, name + " holds John's words").not.toContain(REPLY);
      b.session.purge();
      expect(b.session.flow.strip.get()?.text).toBe("Not sent \u00B7 message \u00B7 Positron item \u00B7 " + why);
    }
  });

  // A text he typed in a Positron chat's composer is in no store and goes with the model: `typed` is sent, he leaves, and `answer` comes. It is said,
  // naming the chat, and kept in the flow's memory for the chat's next composer, once, under its id, and in no store (the coordinator's ruling of
  // 2026-12-23; J261).
  async function typedInAPositronChat(answer: Scripted, why: string): Promise<void> {
    const TYPED = "Skip lane seven.", b = await bench();
    await live(b);
    const archive = item("chat-handover", { positron: true, seq: 1013 });
    b.f.on("GET", wholeOf(ARCHIVE), { status: 200, json: { item: archive } });
    b.f.on("GET", chatOf(ARCHIVE), chatPage(rawMessagesOf(ARCHIVE)));
    await b.session.changed(page([withheldForm(archive)]));
    const model = await settled(b, b.session.stored(ARCHIVE)!);
    await refusedOnceHeLeft(b, model, answer, undefined, TYPED);
    expect([b.session.flow.strip.get(), view(model).prompt]).toEqual([said(b, ARCHIVE, "archive-migrate", why), null]);
    await b.session.changed(change());
    expect(b.session.chatModel(ARCHIVE)).toBeNull();
    const again = await opened(b, b.session.stored(ARCHIVE)!);
    expect([view(again).draft, view(again).line, b.session.flow.takeTextsBack(ARCHIVE)]).toEqual([TYPED, NOT_SENT, []]);
    for (const [name, text] of await everyStore(b)) expect(text, name + " holds John's words").not.toContain(TYPED);
  }

  it("aPositronChatsTypedTextThatHeraRefusesOnceHeHasLeftIsSaidAndKeptForItsNextComposer", () => typedInAPositronChat(CONTROL, WHY));

  it("aPositronChatsTypedTextWhoseCallIsLostOnceHeHasLeftIsSaidAndKeptForItsNextComposer", () => typedInAPositronChat({ fail: true }, OFFLINE_SINCE));

  // He may open the chat again before the session lets the model go: his words stand in its composer once, a personal chat's and a Positron one's, his
  // quick reply and a text he typed, after hera's own refusal and after a proxy's, under which the model had kept the text with its id already.
  it("hisWordsStandOnceWhereHeComesBackToTheChatAtOnce", async () => {
    for (const [positron, typed] of [[false, null], [true, null], [true, "Skip lane seven."]] as const) {
      for (const answer of [CONTROL, PROXY]) {
        const b = await following(), chat = item("chat-handover", { positron, seq: 1013 });
        b.f.on("GET", wholeOf(ARCHIVE), { status: 200, json: { item: chat } });
        b.f.on("GET", chatOf(ARCHIVE), chatPage(rawMessagesOf(ARCHIVE)));
        await b.session.changed(page([positron ? withheldForm(chat) : chat]));
        const model = await settled(b, b.session.stored(ARCHIVE)!);
        await refusedOnceHeLeft(b, model, answer, undefined, typed);
        const again = await opened(b, b.session.stored(ARCHIVE)!);
        expect([again === model, view(again).draft, view(again).line], [positron, typed, answer.status].join(" ")).toEqual([true, typed ?? REPLY, NOT_SENT]);
      }
    }
  });

  // What the page asks of no one goes as it did: a reply that hera reads as a command goes again at once as one, and nothing is said of it.
  it("aReplySheAsksToHaveAsACommandGoesAsOneThoughHeHasLeft", async () => {
    const b = await following();
    b.f.on("GET", chatOf(TALK), fixturePage());
    const model = await settled(b, sample(TALK));
    const asks = gate(b.f, "POST", chatOf(TALK), refuses(422, "confirm_command", "Send as a command?"));
    const sending = model.sendOwnReply(REPLY, tapOn(model));
    await until(() => sentTo(b.f, "POST", chatOf(TALK)).length === 1);
    b.session.closeChat(TALK);
    b.f.on("POST", chatOf(TALK), accepted(H, "message", TALK));
    asks.open();
    await sending;
    await settle();
    expect(bodiesTo(b.f, chatOf(TALK)).map((body) => [body.text, body.as_command])).toEqual([[REPLY, false], [REPLY, true]]);
    expect(b.session.flow.strip.get()).toMatchObject({ text: "Message to ingest-worker-3 \u00B7 Undo", undoable: true, holdId: H });
  });

  // A text he typed in a personal chat's composer stands there still, and in the chat's stored draft: the strip says nothing of it, as before, and
  // what hera asks of it is asked where he comes back to the chat before the model goes.
  it("aTextOfTheComposersIsTheChatsDraftStillAndIsNotSaid", async () => {
    const b = await following();
    b.f.on("GET", chatOf(TALK), fixturePage());
    const model = await settled(b, sample(TALK));
    model.typed("Skip lane seven.");
    const held = gate(b.f, "POST", chatOf(TALK), CONTROL);
    const sending = model.send(tapOn(model));
    await until(() => sentTo(b.f, "POST", chatOf(TALK)).length === 1);
    b.session.closeChat(TALK);
    held.open();
    await sending;
    await settle();
    expect([b.session.flow.strip.get(), view(model).prompt]).toEqual([null, { type: "control", name: "close", effect: "close the topic +nix-config" }]);
    await b.session.changed(change());
    expect(b.session.chatModel(TALK)).toBeNull();
    expect(view(await opened(b, sample(TALK))).draft).toBe("Skip lane seven.");
  });

  // A personal chat's call that got no answer waits in the outbox, as on the screen, and the strip says nothing of it: it goes again by itself.
  it("aCallThatGotNoAnswerWaitsInTheOutboxAsOnTheScreen", async () => {
    const b = await following();
    b.f.on("GET", chatOf(TALK), fixturePage());
    const model = await settled(b, sample(TALK));
    const held = gate(b.f, "POST", chatOf(TALK), { fail: true });
    const sending = model.sendOwnReply(REPLY, tapOn(model));
    await until(() => sentTo(b.f, "POST", chatOf(TALK)).length === 1);
    b.session.closeChat(TALK);
    held.open();
    await sending;
    await settle();
    expect([(await recordsOf(b.db, "outbox")).length, b.session.flow.strip.get(), await recordsOf(b.db, "drafts")]).toEqual([1, null, []]);
  });
});

// A second tab of `first`'s browser: a session of its own over the same
// database, with a port of its own on the same channel and the same locks.
const secondTab = (first: Bench): Promise<Bench> => bench({ db: first.db, clock: first.clock, locks: first.locks, channel: first.channel });

// W7's Task 21 (the plan's decision 9, built by default, pending John's Q31).
// The session hands its flow the channel between the tabs: the tab in which
// John undoes a message that another tab queued tells the others, and the
// tab whose composer of that chat is open has the words at once. The flow's
// and the model's own cases are modelSend.test.ts's.
describe("one session for a pairing: an Undo in another tab told to the chat's open composer (W7, Task 21)", () => {
  it("anUndoInAnotherTabReachesTheChatOpenInThisOne", async () => {
    const first = await following();
    const second = await secondTab(first);
    await live(second);
    const told: JsonValue[] = [];
    // What a third tab hears of an Undo: the tabs' touches are told on the channel too.
    first.channel.port().subscribe((message) => {
      if (JSON.stringify(message).includes("undone")) told.push(message);
    });
    first.f.on("GET", chatOf(TALK), fixturePage());
    const model = await opened(first, sample(TALK));
    // hera is not heard in this tab: the message waits in the outbox, which the two tabs share.
    first.session.connectionChanged("backoff", CONNECTION);
    model.typed("Migrate it.");
    await model.send(tapOn(model));
    expect([view(model).draft, view(model).line]).toEqual(["", QUEUED]);
    model.typed("And then");
    await settle();
    // The other tab, where no screen shows the chat, sends it at its flush, and John undoes it there.
    second.f.on("POST", chatOf(TALK), accepted(H, "message", TALK));
    second.f.on("DELETE", holdOf(H), cancelled(H, "message", TALK));
    await second.session.flow.flush();
    await settle();
    const sent = bodiesTo(second.f, chatOf(TALK));
    expect(sent).toMatchObject([{ text: "Migrate it." }]);
    expect(await second.session.flow.undo()).toEqual({ type: "undone" });
    await settle();
    expect(told).toEqual([{ t: "undone", chat: TALK, message: sent[0]!["message_id"], text: "Migrate it." }]);
    expect([view(model).draft, await new DraftStore(first.db).get(TALK)]).toEqual(["Migrate it.\nAnd then", "Migrate it.\nAnd then"]);
  });
});

describe("one session for a pairing: Settings' rules, and a change told to the other tabs (W5, Task 13)", () => {
  // The plan's case (the design, 7.8; the look's addendum, 2.2 and section 8).
  it("aChangeOfTheSettingsIsToldToTheOtherTabs", async () => {
    const first = await bench();
    const second = await secondTab(first);
    const told: unknown[] = [];
    first.channel.port().subscribe((message) => told.push(message));
    expect([first.session.settingsHeard.get(), second.session.settingsHeard.get()]).toEqual([0, 0]);
    await first.session.saveSettings({ ...first.session.settings.get(), quick_replies: ["On it"] });
    await settle();
    expect(told).toEqual([{ t: "settings" }]);
    expect(second.session.settings.get()).toEqual({ ...DEFAULT_SETTINGS, quick_replies: ["On it"] });
    expect(second.session.settingsHeard.get()).toBe(1);
    // A save that changes nothing posts nothing: the same settings again, and the same in another object.
    await first.session.saveSettings(first.session.settings.get());
    await first.session.saveSettings({ ...first.session.settings.get(), quick_replies: ["On it"] });
    await settle();
    expect(told).toHaveLength(1);
    expect(second.session.settingsHeard.get()).toBe(1);
    // The first never hears itself.
    expect(first.session.settingsHeard.get()).toBe(0);
    // And the second's own change is told to the first.
    await second.session.saveSettings({ ...second.session.settings.get(), hold_seconds: 1 });
    await settle();
    expect(told).toHaveLength(2);
    expect([first.session.settings.get(), first.session.settingsHeard.get()]).toEqual([{ ...DEFAULT_SETTINGS, quick_replies: ["On it"], hold_seconds: 1 }, 1]);
    expect(second.session.settingsHeard.get()).toBe(1);
  });

  it("theSessionKeepsTheHoldInItsRangeAndEveryWriteCarriesIt", async () => {
    const b = await following();
    await b.session.saveSettings({ ...b.session.settings.get(), hold_seconds: 9 });
    expect([b.session.settings.get().hold_seconds, (await b.settings.read()).hold_seconds]).toEqual([5, 5]);
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    await b.session.swipeAnswer(show(sample(POLL)), "1", false);
    expect(bodiesTo(b.f, answerOf(POLL)).map((body) => body.hold_ms)).toEqual([5000]);
    await b.session.saveSettings({ ...b.session.settings.get(), hold_seconds: -2 });
    await b.session.saveSettings({ ...b.session.settings.get(), hold_seconds: 2.6 });
    expect([b.session.settings.get().hold_seconds, (await b.settings.read()).hold_seconds]).toEqual([3, 3]);
  });

  // The ruling F18: every write of the record the session makes is told, a trip among them.
  it("aTripIsToldToTheOtherTabsAndTurnsTheirFullSwipeOff", async () => {
    const first = await following();
    const second = await secondTab(first);
    const told: unknown[] = [];
    first.channel.port().subscribe((message) => told.push(message));
    const ids = Array.from({ length: 60 }, (_, n) => "qna:" + (n + 1).toString(16).padStart(12, "0"));
    for (const id of ids) await first.session.timing.swipeAnswered(sample(POLL, { id }), "1", true);
    expect(await first.session.timing.corrected(ids[0]!)).toBe(true);
    expect([first.session.fullSwipe.get(), second.session.fullSwipe.get()]).toEqual([true, true]);
    // The second correction is the session's own, which judges after it.
    await first.session.chatOpenedOn(ids[1]!);
    await settle();
    const tripped = { ...DEFAULT_SETTINGS, quick_replies: [], full_swipe_tripped_at: "2026-11-07T22:20:05.000Z", full_swipe_trip_corrected: 2, full_swipe_trip_answers: 60 };
    expect(told).toEqual([{ t: "settings" }]);
    expect([first.session.fullSwipe.get(), first.session.settings.get()]).toEqual([false, tripped]);
    expect([second.session.fullSwipe.get(), second.session.settings.get(), second.session.settingsHeard.get()]).toEqual([false, tripped, 1]);
    // The second tab recorded no trip of its own: the one record is the first's, and nothing more was told.
    expect(await first.settings.read()).toEqual(tripped);
    // A change of the switch in the second tab clears the trip in both.
    await second.session.saveSettings({ ...second.session.settings.get(), full_swipe: "on" });
    await settle();
    expect(told).toHaveLength(2);
    expect([first.session.fullSwipe.get(), first.session.settings.get(), first.session.settingsHeard.get()])
      .toEqual([true, { ...DEFAULT_SETTINGS, quick_replies: [], full_swipe: "on" }, 1]);
  });

  // The ruling F18: the theme's controller writes its key of the record by
  // itself (app/theme.ts), so the screen that changes the theme tells the
  // other tabs through the session once that write has ended.
  it("theThemesWriteIsToldByTheSameMessage", async () => {
    const first = await bench();
    const second = await secondTab(first);
    const told: unknown[] = [];
    first.channel.port().subscribe((message) => told.push(message));
    await first.settings.write({ ...(await first.settings.read()), theme: "dark" });
    first.session.settingsWritten();
    await settle();
    expect(told).toEqual([{ t: "settings" }]);
    expect([second.session.settings.get().theme, second.session.settingsHeard.get(), first.session.settingsHeard.get()]).toEqual(["dark", 1, 0]);
    // A message that finds the record as this tab holds it still counts: the theme follows the count, and reads the store itself.
    first.session.settingsWritten();
    await settle();
    expect(second.session.settingsHeard.get()).toBe(2);
  });

  it("aMessageOfAnotherShapeIsLeftToItsOwnListener", async () => {
    const first = await bench();
    const second = await secondTab(first);
    await first.settings.write({ ...(await first.settings.read()), hold_seconds: 1 });
    const port = first.channel.port();
    const others: JsonValue[] = [{ t: "touch", at: T0 }, { t: "pane", op: "take" }, { t: "setting" }, { T: "settings" }, { settings: true }, "settings", ["settings"],
      null, 7];
    for (const message of others) port.post(message);
    await settle();
    expect([second.session.settingsHeard.get(), second.session.settings.get().hold_seconds]).toEqual([0, 3]);
    port.post({ t: "settings" });
    await settle();
    expect([second.session.settingsHeard.get(), second.session.settings.get().hold_seconds]).toEqual([1, 1]);
  });

  // A message that arrives while this tab's own save is on its way reads the
  // record as it was before that save: it is not put over what John just set.
  it("aMessageHeardWhileASaveIsOnItsWayLeavesTheSaveStanding", async () => {
    const first = await bench();
    const second = await secondTab(first);
    const saving = second.session.saveSettings({ ...second.session.settings.get(), hold_seconds: 5 });
    first.session.settingsWritten();
    await saving;
    await settle();
    expect([second.session.settings.get().hold_seconds, (await second.settings.read()).hold_seconds, second.session.settingsHeard.get()]).toEqual([5, 5, 1]);
    // The save was told in its turn, and the first tab holds it.
    expect(first.session.settings.get().hold_seconds).toBe(5);
  });

  it("aRecordThatCannotBeReadLeavesTheSettingsAndStillCounts", async () => {
    const first = await bench();
    const second = await secondTab(first);
    await second.session.saveSettings({ ...second.session.settings.get(), hold_seconds: 4 });
    await settle();
    const tx = first.db.transaction("settings", "readwrite");
    tx.objectStore("settings").put({ hold_seconds: "four" }, "settings");
    await new Promise<void>((resolve) => {
      tx.oncomplete = () => resolve();
    });
    first.session.settingsWritten();
    await settle();
    expect([second.session.settings.get().hold_seconds, second.session.settingsHeard.get(), second.faults]).toEqual([4, 1, []]);
    // A save over a record that cannot be read is written as given, and told: whether it changed the record cannot be known.
    const told: unknown[] = [];
    first.channel.port().subscribe((message) => told.push(message));
    await second.session.saveSettings(second.session.settings.get());
    await settle();
    expect(told).toEqual([{ t: "settings" }]);
    expect([(await first.settings.read()).hold_seconds, first.session.settings.get().hold_seconds, first.session.settingsHeard.get()]).toEqual([4, 4, 2]);
  });

  it("aClosedSessionNeitherTellsNorHears", async () => {
    const first = await bench();
    const second = await secondTab(first);
    const told: unknown[] = [];
    first.channel.port().subscribe((message) => told.push(message));
    await second.session.close();
    await first.session.saveSettings({ ...first.session.settings.get(), hold_seconds: 1 });
    await settle();
    expect(told).toHaveLength(1);
    expect([second.session.settingsHeard.get(), second.session.settings.get().hold_seconds]).toEqual([0, 3]);
    second.session.settingsWritten();
    await second.session.saveSettings({ ...DEFAULT_SETTINGS, hold_seconds: 2 });
    await settle();
    expect(told).toHaveLength(1);
    expect(first.session.settingsHeard.get()).toBe(0);
    // A session that closes while the record it was told of is being read takes nothing of it.
    const third = await secondTab(first);
    expect(third.session.settings.get().hold_seconds).toBe(1);
    let give: (kept: Settings) => void = () => {};
    const read = vi.spyOn(third.settings, "read").mockImplementation(() => new Promise<Settings>((resolve) => {
      give = resolve;
    }));
    first.session.settingsWritten();
    await until(() => read.mock.calls.length === 1);
    await third.session.close();
    give({ ...DEFAULT_SETTINGS, quick_replies: [], hold_seconds: 4 });
    await settle();
    expect([third.session.settingsHeard.get(), third.session.settings.get().hold_seconds]).toEqual([0, 1]);
    read.mockRestore();
  });

  // A listener of the page's own that throws as it is told of the settings, of the count or of the full swipe keeps the session from nothing.
  it("aListenerThatThrowsAsTheSettingsAreHeardIsHandedToTheFaultPath", async () => {
    const first = await bench();
    const second = await secondTab(first);
    const thrown = [new Error("a listener of the settings"), new Error("a listener of the count"), new Error("a listener of the full swipe")];
    second.session.settings.subscribe(() => {
      throw thrown[0];
    });
    second.session.settingsHeard.subscribe(() => {
      throw thrown[1];
    });
    second.session.fullSwipe.subscribe(() => {
      throw thrown[2];
    });
    await first.session.saveSettings({ ...first.session.settings.get(), full_swipe: "off" });
    await settle();
    expect(second.faults).toEqual(thrown);
    expect([second.session.settings.get().full_swipe, second.session.settingsHeard.get(), second.session.fullSwipe.get()]).toEqual(["off", 1, false]);
  });
});

describe("InboxAppTests.swift", () => {
  it("foregroundSyncsAndLinksFindTheirItems", async () => {
    const b = await following();
    // The eleven the Inbox lists (J126), and clio's two of them, which stand in its groups: both counted from the rows, where the gateway's counts were read.
    expect(b.session.stream.view.get().title).toBe("Inbox 11 \u00B7 2 on clio");
    expect(await b.session.resolveTag(POLL_TAG)).toEqual({ type: "item", id: POLL, tag: POLL_TAG });
    b.f.on("GET", ITEMS, { status: 404, json: refusal("unknown_tag", "No item for that link.") });
    expect(await b.session.resolveTag("ffffffffffffffff")).toEqual({ type: "noItem" });
  });

  it("backgroundForgetsPositronAndReportsAbsence", async () => {
    const b = await following();
    b.f.on("GET", wholeOf(POSITRON), { status: 200, json: { item: fetchedPositron("Shard 12 failed twice.") } });
    expect((await b.session.whole(POSITRON)).item?.withheld).toBe(false);
    const purges = b.session.purges.get();
    b.session.setVisible(false);
    await settle();
    expect(b.session.purges.get()).toBe(purges + 1);
    const last = b.f.requests[b.f.requests.length - 1]!;
    expect([last.method, last.path, bodyOf(last)]).toEqual(["POST", PRESENCE, { foreground: false, touched_at: null }]);
    expect((await b.session.whole(POSITRON)).item, "the cache holds no copy").toBeNull();
  });

  it("wholeItemsKeepPositronTextOutOfTheStore", async () => {
    const b = await following();
    await b.cache.applyPage({ items: STREAM, next: 1012, counts: COUNTS, health: null, roster: [], syncedAt: T0 }, await b.cache.stand());
    b.f.on("GET", wholeOf(POLL), { status: 200, json: { item: item("c17-poll") } });
    b.f.on("GET", wholeOf(POSITRON), { status: 200, json: { item: fetchedPositron("Shard 12 failed twice.") } });
    // A personal item's context comes with the read. The cache keeps none (7.3), where the Swift's store saves it.
    expect((await b.session.whole(POLL)).item?.context).toBe(item("c17-poll").context);
    expect((await b.cache.item(POLL))?.context).toBeNull();
    expect((await b.session.whole(POSITRON)).item?.withheld).toBe(false);
    expect((await b.cache.item(POSITRON))?.withheld).toBe(true);
    expect(b.session.stored(POSITRON)?.withheld).toBe(true);
  });

  it("undoingAFullSwipeCountsAsACorrection", async () => {
    const b = await following();
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    b.f.on("DELETE", holdOf(H), cancelled(H, "answer", POLL));
    expect(await b.session.swipeAnswer(show(sample(POLL)), "1", true)).toEqual({ type: "held", holdId: H });
    expect(await b.session.flow.undo()).toEqual({ type: "undone" });
    await settle();
    expect((await logged(b))[0]?.corrected).toBe(true);
  });

  it("queuedAnswersGoWhenASyncSucceeds", async () => {
    const b = await following();
    b.session.connectionChanged("backoff", CONNECTION);
    expect(await b.session.swipeAnswer(show(sample(POLL)), "1", false)).toEqual({ type: "queued" });
    expect(await recordsOf(b.db, "outbox")).toHaveLength(1);
    expect(b.f.requests).toEqual([]);
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    b.session.connectionChanged("live", CONNECTION);
    await settle();
    expect(bodiesTo(b.f, answerOf(POLL)).map((body) => body.outbox)).toEqual([true]);
    expect(await recordsOf(b.db, "outbox")).toEqual([]);
  });
});

describe("InboxAppContractTests.swift", () => {
  // The hold's doubling is the setting `double_hold` (E17), where the native app asks whether VoiceOver runs.
  it("settingsAreKeptAndVoiceOverDoublesTheHold", async () => {
    const b = await following();
    expect(b.session.settings.get()).toEqual(DEFAULT_SETTINGS);
    const chosen = { ...DEFAULT_SETTINGS, quick_replies: [], hold_seconds: 2, full_swipe: "off" as const, double_hold: true };
    await b.session.saveSettings(chosen);
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    await b.session.swipeAnswer(show(sample(POLL)), "1", false);
    expect(bodiesTo(b.f, answerOf(POLL)).map((body) => body.hold_ms)).toEqual([4000]);
    const reopened = await bench({ db: b.db });
    expect(reopened.session.settings.get()).toEqual(chosen);
    // W5's plan, for the two ends of the hold's range (S6.6): 5 s doubled is 10,000 ms, and no hold doubled is none.
    for (const [seconds, carried] of [[5, 10_000], [0, 0]] as const) {
      const other = await following();
      await other.session.saveSettings({ ...DEFAULT_SETTINGS, quick_replies: [], hold_seconds: seconds, double_hold: true });
      other.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
      await other.session.swipeAnswer(show(sample(POLL)), "1", false);
      expect(bodiesTo(other.f, answerOf(POLL)).map((body) => body.hold_ms), String(seconds) + " s doubled").toEqual([carried]);
    }
  });

  it("aChangeTheLiveLoopReportsSendsTheOutboxsDueAnswers", async () => {
    const b = await following();
    const answers: Scripted[] = [{ fail: true }, accepted(H, "answer", POLL)];
    b.f.on("POST", answerOf(POLL), () => answers.shift() ?? { fail: true });
    expect(await b.session.swipeAnswer(show(sample(POLL)), "1", false)).toEqual({ type: "queued" });
    expect(await recordsOf(b.db, "outbox")).toHaveLength(1);
    // A frame the stream brings, of a type this build passes over.
    await b.session.changed(change());
    await settle();
    expect(await recordsOf(b.db, "outbox")).toEqual([]);
    const sent = bodiesTo(b.f, answerOf(POLL));
    expect(sent.map((body) => body.outbox)).toEqual([false, true]);
    expect(sent[1]!.answer_id).toBe(sent[0]!.answer_id);
  });

  it("aChangeAppliedWhileNotInFrontFlushesNothing", async () => {
    const b = await bench({ prepare: waiting(sample(POLL), T0 - 60_000) });
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    await b.session.changed(page(STREAM));
    await b.session.changed(frame(sample(POLL, { seq: 1013 })));
    await settle();
    expect([sentTo(b.f, "POST", answerOf(POLL)).length, (await recordsOf(b.db, "outbox")).length]).toEqual([0, 1]);
    await live(b);
    expect(sentTo(b.f, "POST", answerOf(POLL))).toHaveLength(1);
    // A page just hidden, which the engine has not yet left `live` for: a change it had on its way flushes nothing either.
    await waiting(sample(MENU), T0, "screen")(b.db);
    b.f.on("POST", answerOf(MENU), accepted(H2, "answer", MENU));
    b.session.setVisible(false);
    await b.session.changed(frame(sample(POLL, { seq: 1014 })));
    await settle();
    expect(sentTo(b.f, "POST", answerOf(MENU))).toEqual([]);
    b.session.setVisible(true);
    await b.session.changed(frame(sample(POLL, { seq: 1015 })));
    await settle();
    expect(sentTo(b.f, "POST", answerOf(MENU))).toHaveLength(1);
  });

  it("aForegroundSendsTheOutboxsDueAnswersBeforeItEnds", async () => {
    const b = await bench({ prepare: waiting(sample(POLL), T0 - 60_000) });
    expect(queued(b)).toEqual([POLL]);
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    await live(b);
    expect([await recordsOf(b.db, "outbox"), queued(b)]).toEqual([[], []]);
    expect(bodiesTo(b.f, answerOf(POLL)).map((body) => body.outbox)).toEqual([true]);
  });

  // The Swift's anOldOutboxAnswerHeadsItsRunAndWaitsForReview, under J82's rule: the review's one row heads the questions.
  it("anOldOutboxAnswerHeadsTheQuestionsAndWaitsForReview", async () => {
    const b = await following({ prepare: waiting(sample(POLL), T0 - 700_000) });
    expect(b.session.stream.view.get().sections.questions[0]).toEqual({ type: "notSent", count: 1 });
    expect(queued(b)).toEqual([POLL]);
    expect(sentTo(b.f, "POST", answerOf(POLL))).toEqual([]);
    // Its item's bar reads its line under the review.
    expect([...b.session.local.get().reviewLines]).toEqual([[POLL, "Answer 1, given " + hm(T0 - 700_000, "UTC") + " offline"]]);
  });

  // The Swift's flow passes over an answer refused for its host until the
  // health reports the host back or the app comes to the front. This flow
  // passes over it for the flush that met the refusal, and the next flush
  // tries it again (item/answerFlow.ts), so each change while hera is heard
  // asks once more, where the Swift's sync asks nothing: the answer waits
  // either way, and goes once hera takes it.
  it("anAnswerRefusedForItsHostWaitsForTheNextForeground", async () => {
    const unreachable: Scripted = { status: 503, json: { error: { code: "host_unreachable", reason: "clio unreachable: answer when it is back.", args: { host: "clio" },
      retry_after_s: null } } };
    const b = await bench({ prepare: waiting(sample(MENU), T0, "screen") });
    b.f.on("POST", answerOf(MENU), unreachable);
    await live(b);
    expect([sentTo(b.f, "POST", answerOf(MENU)).length, queued(b)]).toEqual([1, [MENU]]);
    await b.session.changed(page(STREAM));
    await settle();
    expect([sentTo(b.f, "POST", answerOf(MENU)).length, queued(b)], "the next flush tries it again").toEqual([2, [MENU]]);
    b.session.setVisible(false);
    b.session.connectionChanged("hidden", CONNECTION);
    b.f.on("POST", answerOf(MENU), accepted(H, "answer", MENU));
    await live(b);
    expect([sentTo(b.f, "POST", answerOf(MENU)).length, queued(b)]).toEqual([3, []]);
  });

  it("anUndoneAnswerWhoseCallWasLostEndsWhenASyncAMinuteOnShowsHeraNeverHadIt", async () => {
    const b = await following();
    const posted = gate(b.f, "POST", answerOf(POLL), { fail: true });
    const swipe = b.session.swipeAnswer(show(sample(POLL)), "1", false);
    await until(() => b.f.requests.length === 1);
    expect(await b.session.flow.undo()).toEqual({ type: "waiting" });
    posted.open();
    await swipe;
    expect([sending(b), displayed(b).includes(POLL)]).toEqual([[POLL], false]);
    await b.clock.advance(30_000);
    await b.session.changed(page([sample(POLL)], { serverTime: formatWireTime(T0 + 30_000) }));
    expect([sending(b), displayed(b).includes(POLL)], "a sync 30 s on keeps it").toEqual([[POLL], false]);
    await b.clock.advance(30_000);
    await b.session.changed(page([sample(POLL)], { serverTime: formatWireTime(T0 + 60_000) }));
    expect([sending(b), displayed(b).includes(POLL)]).toEqual([[], true]);
  });

  it("anUndoneAnswerWhoseCallWasLostWaitsForTheLastPageOfACatchUp", async () => {
    const minuteOn = "2026-11-07T22:21:06.000Z";
    const b = await bench();
    await live(b);
    await b.session.changed(page([sample(POLL)]));
    const posted = gate(b.f, "POST", answerOf(POLL), { fail: true });
    const swipe = b.session.swipeAnswer(show(sample(POLL)), "1", false);
    await until(() => b.f.requests.length === 1);
    expect(await b.session.flow.undo()).toEqual({ type: "waiting" });
    posted.open();
    await swipe;
    expect(sending(b), "the Undo waits for a sync").toEqual([POLL]);
    const answerId = String(bodiesTo(b.f, answerOf(POLL))[0]!.answer_id);

    const held = sample(POLL, { seq: 1003, rev: 2, state: "held", stream: null, answer: answerOfDevice(answerId,
      { state: "held", code: null, text: "Answered 1 \u00B7 ares-pipeline \u00B7 Undo", at: null }, { hold_id: H, due_at: "2026-11-07T22:21:10.000Z" }) });
    b.f.on("DELETE", holdOf(H), cancelled(H, "answer", POLL));
    // The first page of the catch-up, served a minute on and short of hera's head: the item it leaves cannot yet show the answer.
    await b.session.changed(change({ counts: { ...COUNTS, badge: 5 }, roster: [] }));
    await settle();
    expect([sending(b), deletes(b.f)], "a page short of head keeps the write, however late hera served it").toEqual([[POLL], []]);
    // The page that reaches head shows the answer held, and the DELETE goes.
    await b.session.changed(page([held], { serverTime: minuteOn }));
    await settle();
    expect([sending(b), deletes(b.f)]).toEqual([[], [holdOf(H)]]);
  });

  it("anUndoGivenBeforeTheReplyToAnAcceptedAnswerWasLostDeletesItsHoldByTheItem", async () => {
    const b = await following();
    const posted = gate(b.f, "POST", answerOf(POLL), { fail: true });
    const swipe = b.session.swipeAnswer(show(sample(POLL)), "1", false);
    await until(() => b.f.requests.length === 1);
    await b.session.flow.undo();
    posted.open();
    await swipe;
    expect([sending(b), deletes(b.f)], "the Undo waits for a sync").toEqual([[POLL], []]);
    // hera took the answer: the sync after the loss brings the hold's event and the item that holds the answer together.
    const answerId = String(bodiesTo(b.f, answerOf(POLL))[0]!.answer_id);
    const held = sample(POLL, { seq: 1014, rev: 2, state: "held", stream: null, answer: answerOfDevice(answerId, { state: "held", code: null, text: null, at: null },
      { hold_id: H, due_at: "2026-11-07T22:20:08.000Z" }) });
    b.f.on("DELETE", holdOf(H), cancelled(H, "answer", POLL));
    await b.session.changed(page([held], { holds: [hold(H, "answer", POLL, "held")] }));
    await settle();
    expect([sending(b), deletes(b.f)]).toEqual([[], [holdOf(H)]]);
    // The Undo gave the item back.
    await b.session.changed(page([sample(POLL, { seq: 1016, rev: 3 })], { holds: [hold(H, "answer", POLL, "cancelled")] }));
    expect([b.session.stored(POLL)?.state, displayed(b).includes(POLL)]).toEqual(["open", true]);
  });

  it("anUndoGivenBeforeTheReplyToAnAcceptedAnswerWasLostDeletesTheHoldItsEventNamed", async () => {
    const b = await following();
    const posted = gate(b.f, "POST", answerOf(POLL), { fail: true });
    const swipe = b.session.swipeAnswer(show(sample(POLL)), "1", false);
    await until(() => b.f.requests.length === 1);
    // The stream pushes the hold's event first, as hera announces a hold before the item it holds, while the call is out.
    await b.session.changed(change({ holds: [hold(H, "answer", POLL, "held")] }));
    const answerId = String(bodiesTo(b.f, answerOf(POLL))[0]!.answer_id);
    await b.session.changed(frame(sample(POLL, { seq: 1014, rev: 2, state: "held", stream: null, answer: answerOfDevice(answerId,
      { state: "held", code: null, text: null, at: null }, { hold_id: H, due_at: "2026-11-07T22:20:08.000Z" }) })));
    expect(b.session.stored(POLL)?.state).toBe("held");
    b.f.on("DELETE", holdOf(H), cancelled(H, "answer", POLL));
    await b.session.flow.undo();
    posted.open();
    await swipe;
    await settle();
    expect([sending(b), deletes(b.f)]).toEqual([[], [holdOf(H)]]);
  });

  it("anUndoneBatchReadBringsItsNoticeBackToTheStream", async () => {
    const b = await following();
    b.f.on("POST", BATCH, accepted(H, "read-batch", NOTICE));
    b.f.on("DELETE", holdOf(H), cancelled(H, "read-batch", NOTICE));
    expect(await b.session.flow.write({ type: "readBatch", ids: [NOTICE] }, null)).toEqual({ type: "held", holdId: H });
    // hera takes the notice `held`, out of the stream, while its hold lasts.
    await b.session.changed(frame(sample(NOTICE, { seq: 1013, rev: 2, state: "held", stream: null })));
    expect(displayed(b).includes(NOTICE)).toBe(false);
    expect(await b.session.flow.undo()).toEqual({ type: "undone" });
    await b.session.changed(change({ items: [NOTICE], snapshots: [sample(NOTICE, { seq: 1015, rev: 3 })], holds: [hold(H, "read-batch", NOTICE, "cancelled", { targets: [NOTICE] })] }));
    // In the stream's rows again at once.
    expect([b.session.stored(NOTICE)?.state, displayed(b).includes(NOTICE)]).toEqual(["open", true]);
  });

  it("onlyASwipeTheFlowTakesIsLogged", async () => {
    const b = await following();
    expect((await b.session.swipeAnswer(show(sample(PERMISSION)), "1", true)).type).toBe("refused");
    expect([await logged(b), b.session.flow.strip.get()?.text]).toEqual([[], "Risky: answer it on the item screen."]);
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    await b.session.swipeAnswer(show(sample(POLL)), "1", true);
    expect(await logged(b)).toMatchObject([{ item_id: POLL, key: "1", path: "swipe", full_swipe: true, corrected: false }]);
    expect(b.f.requests.map((request) => request.path)).toEqual([answerOf(POLL)]);
  });

  it("anUndoWhileTheSwipeIsOnItsWayCountsOnceTheAnswerIsLogged", async () => {
    const b = await following();
    const posted = gate(b.f, "POST", answerOf(POLL), accepted(H, "answer", POLL));
    b.f.on("DELETE", holdOf(H), cancelled(H, "answer", POLL));
    const swipe = b.session.swipeAnswer(show(sample(POLL)), "1", true);
    await until(() => b.f.requests.length === 1);
    expect(b.session.flow.strip.get()?.undoable).toBe(true);
    expect(await b.session.flow.undo()).toEqual({ type: "waiting" });
    expect(await logged(b)).toEqual([]);
    posted.open();
    await swipe;
    await settle();
    expect(await logged(b)).toMatchObject([{ full_swipe: true, corrected: true }]);
    expect(deletes(b.f)).toEqual([holdOf(H)]);
  });

  // A second swipe refused while the first is still out leaves the first's Undo counted: swipes are known by their answers, not by their items.
  it("aSecondSwipeRefusedWhileTheFirstIsOutKeepsTheFirstsCorrection", async () => {
    const b = await following();
    const posted = gate(b.f, "POST", answerOf(POLL), accepted(H, "answer", POLL));
    b.f.on("DELETE", holdOf(H), cancelled(H, "answer", POLL));
    const swipe = b.session.swipeAnswer(show(sample(POLL)), "1", true);
    await until(() => b.f.requests.length === 1);
    await b.session.flow.undo();
    expect((await b.session.swipeAnswer(show(sample(POLL)), "2", true)).type).toBe("refused");
    expect(await logged(b), "the refused second swipe writes no record").toEqual([]);
    posted.open();
    await swipe;
    await settle();
    expect(await logged(b)).toMatchObject([{ key: "1", full_swipe: true, corrected: true }]);
  });

  // The verdict is read again after each swipe answer and each correction,
  // where the Swift judges at each update of its stream: so the last of the
  // 60 answers is a swipe through the session, and the second correction an
  // Undo of it.
  it("aFullSwipeTripLastsUntilTheSettingChanges", async () => {
    const clock = new TestClock(T0);
    const b = await following({ clock });
    expect([b.session.fullSwipe.get(), b.session.settings.get().full_swipe_tripped_at]).toEqual([true, null]);
    const ids = Array.from({ length: 59 }, (_, n) => "qna:" + (n + 1).toString(16).padStart(12, "0"));
    for (const id of ids) await b.session.timing.swipeAnswered(sample(POLL, { id }), "1", true);
    expect(await b.session.timing.corrected(ids[0]!)).toBe(true);
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    b.f.on("DELETE", holdOf(H), cancelled(H, "answer", POLL));
    await b.session.swipeAnswer(show(sample(POLL)), "1", true);
    expect(b.session.fullSwipe.get(), "1 of 60 corrected").toBe(true);
    await b.session.flow.undo();
    await settle();
    expect([b.session.fullSwipe.get(), b.session.settings.get().full_swipe_tripped_at], "2 of 60 corrected").toEqual([false, "2026-11-07T22:20:05.000Z"]);
    const tripped = { ...DEFAULT_SETTINGS, quick_replies: [], full_swipe_tripped_at: "2026-11-07T22:20:05.000Z", full_swipe_trip_corrected: 2, full_swipe_trip_answers: 60 };
    expect(await b.settings.read()).toEqual(tripped);

    await clock.advance(31 * 86_400_000);
    const reopened = await bench({ db: b.db, clock });
    expect(await logged(reopened), "the records have aged out").toEqual([]);
    expect([reopened.session.fullSwipe.get(), reopened.session.settings.get()]).toEqual([false, tripped]);
    expect(fullSwipeTripLine(reopened.session.settings.get()), "the counts kept with the trip").toBe("Full swipe turned off: 2 of 60 corrected");
    await reopened.session.saveSettings({ ...reopened.session.settings.get(), full_swipe: "on" });
    expect([reopened.session.fullSwipe.get(), reopened.session.settings.get().full_swipe_tripped_at]).toEqual([true, null]);
    await reopened.session.saveSettings({ ...reopened.session.settings.get(), full_swipe: "automatic" });
    expect([reopened.session.fullSwipe.get(), reopened.session.settings.get().full_swipe_tripped_at]).toEqual([true, null]);
    expect(await reopened.settings.read()).toEqual({ ...DEFAULT_SETTINGS, quick_replies: [] });
    await reopened.session.saveSettings({ ...reopened.session.settings.get(), full_swipe: "off" });
    expect([reopened.session.fullSwipe.get(), reopened.session.settings.get().full_swipe_tripped_at]).toEqual([false, null]);
  });

  // The Swift's `fullSwipeTripLine()` of its app is the rule `fullSwipeTripLine`
  // over the session's settings (settings/rules.ts). The second correction is
  // Chat opened on the item, a correction through the session, which judges
  // after it, where the Swift judges at the next update of its stream.
  it("theSettingsSayWhyTheFullSwipeTurnedOff", async () => {
    const clock = new TestClock(T0);
    const b = await following({ clock });
    const line = (): string | null => fullSwipeTripLine(b.session.settings.get());
    // `n` swipe answers, to the items numbered from `first`, full swipes or not; their ids.
    const answered = async (n: number, first: number, full: boolean): Promise<string[]> => {
      const ids = Array.from({ length: n }, (_, at) => "qna:" + (first + at).toString(16).padStart(12, "0"));
      for (const id of ids) await b.session.timing.swipeAnswered(sample(POLL, { id }), "1", full);
      return ids;
    };
    const early = await answered(1, 1, true);
    expect(await b.session.timing.corrected(early[0]!)).toBe(true);
    await clock.advance(31 * DAY_MS);
    const ids = await answered(60, 100, true);
    await answered(3, 200, false);
    expect(line()).toBeNull();
    expect(await b.session.timing.corrected(ids[0]!)).toBe(true);
    await b.session.chatOpenedOn(ids[1]!);
    expect([b.session.fullSwipe.get(), b.session.settings.get().full_swipe_tripped_at]).toEqual([false, formatWireTime(T0 + 31 * DAY_MS)]);
    expect(line()).toBe("Full swipe turned off: 2 of 60 corrected");
    await b.session.saveSettings({ ...b.session.settings.get(), full_swipe: "on" });
    expect([b.session.fullSwipe.get(), line()]).toEqual([true, null]);
    // A trip kept beside On, as settings saved whole keep it when the setting stays On, turns nothing off.
    await b.session.saveSettings({ ...DEFAULT_SETTINGS, quick_replies: [], full_swipe: "on", full_swipe_tripped_at: formatWireTime(clock.now()) });
    expect([b.session.settings.get().full_swipe_tripped_at, b.session.fullSwipe.get(), line()]).toEqual([formatWireTime(T0 + 31 * DAY_MS), true, null]);
    await b.session.saveSettings({ ...b.session.settings.get(), full_swipe: "off" });
    expect(line()).toBeNull();
    // The records still hold more than 2% corrected, so Automatic trips again at once, and the line says so.
    await b.session.saveSettings({ ...b.session.settings.get(), full_swipe: "automatic" });
    expect([b.session.fullSwipe.get(), line()]).toEqual([false, "Full swipe turned off: 2 of 60 corrected"]);
  });

  it("johnsOwnAnswerLeavesTheStreamAsHis", async () => {
    const b = await following();
    const read = generation(b);
    expect(displayed(b).includes(POLL)).toBe(true);
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    await b.session.swipeAnswer(show(sample(POLL)), "1", false);
    expect(displayed(b).includes(POLL)).toBe(false);
    await b.session.changed(page([sample(POLL, { seq: 1013, rev: 2, state: "held", stream: null })]));
    expect([b.session.stored(POLL)?.state, b.session.stream.departedSince(read).has(POLL)]).toEqual(["held", false]);
  });

  it("aRowResolvedElsewhereStaysDepartedThroughTheChangeThatSettlesJohnsAnswer", async () => {
    const b = await following();
    const read = generation(b);
    expect(displayed(b).includes(STQ)).toBe(true);
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    await b.session.swipeAnswer(show(sample(POLL)), "1", false);
    const answerId = String(bodiesTo(b.f, answerOf(POLL))[0]!.answer_id);
    // One sync brings John's answer recorded and the steward's question read on another device.
    await b.clock.advance(4_000);
    await b.session.changed(page([
      sample(POLL, { seq: 1013, rev: 2, state: "answered", stream: null, answer: answerOfDevice(answerId, { state: "recorded", code: null, text: RECORDED, at: null }) }),
      sample(STQ, { seq: 1014, rev: 2, state: "read", stream: null, reason: { code: "read", text: "Read on iPad", at: "2026-11-07T22:20:08.000Z" } }),
    ], { holds: [hold(H, "answer", POLL, "applied")], serverTime: formatWireTime(T0 + 4_000) }));
    expect(sending(b)).toEqual([]);
    expect([...b.session.stream.departedSince(read)]).toEqual([STQ]);
  });

  // A live answer whose call was lost waits in the outbox, its item no
  // longer `sending`. hera took it all the same, and its frames come after:
  // the hold's, which names no answer id and is no answer's by itself, and
  // the item's, which names the hold under the answer's id. The session
  // shows the flow the item of every answer in the outbox, so the answer
  // learns its hold, and John's Undo under the Queued strip sends its DELETE
  // at once, with no further change. The page is hidden, so that no flush
  // sends the entry again meanwhile.
  it("theFlowIsShownTheItemOfALostAnswerThatWaitsInTheOutbox", async () => {
    const b = await following();
    b.f.on("POST", answerOf(POLL), { fail: true });
    b.f.on("DELETE", holdOf(H), cancelled(H, "answer", POLL));
    expect(await b.session.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    const answerId = String(bodiesTo(b.f, answerOf(POLL))[0]?.answer_id);
    expect([sending(b), queued(b)]).toEqual([[], [POLL]]);
    b.session.setVisible(false);
    await b.session.changed(change({ holds: [hold(H, "answer", POLL, "held")] }));
    await b.session.changed(frame(sample(POLL, { seq: 1013, rev: 2, state: "held", stream: null,
      answer: answerOfDevice(answerId, { state: "held", code: null, text: null, at: null }, { path: "screen", hold_id: H, due_at: "2026-11-07T22:20:08.000Z" }) })));
    expect(sentTo(b.f, "POST", answerOf(POLL))).toHaveLength(1);
    expect(await b.session.flow.undo()).toEqual({ type: "waiting" });
    await until(() => deletes(b.f).length === 1);
    expect(deletes(b.f)).toEqual([holdOf(H)]);
  });

  // An answer queued while hera could not be reached keeps its asker's
  // title in the outbox. When a change then shows the item as a Positron
  // item, the session shows the flow that snapshot, the item being one whose
  // answer waits, and the title leaves the store: the entry is titled by its
  // item's id (C1.6; the design, 7.3).
  it("aQueuedAnswersTitleLeavesTheStoreWhenItsItemTurnsPositron", async () => {
    const b = await following();
    b.session.connectionChanged("backoff", CONNECTION);
    expect(await b.session.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    expect(await recordsOf(b.db, "outbox")).toMatchObject([{ target: POLL, title: "ares-pipeline" }]);
    await b.session.changed(frame(withheldForm(sample(POLL, { seq: 1013, rev: 2, positron: true }))));
    await b.session.flow.refreshQueued();
    expect(await recordsOf(b.db, "outbox")).toMatchObject([{ target: POLL, key: "1", title: POLL }]);
    expect(JSON.stringify(await recordsOf(b.db, "outbox"))).not.toContain("ares-pipeline");
  });

  it("aRowResolvedElsewhereReachesTheScreenThoughTheFlushUpdatesTheStreamFirst", async () => {
    const b = await following();
    const read = generation(b);
    expect([...b.session.stream.departedSince(read)]).toEqual([]);
    b.f.on("POST", answerOf(POLL), { fail: true });
    expect(await b.session.swipeAnswer(show(sample(POLL)), "1", false)).toEqual({ type: "queued" });
    expect([(await recordsOf(b.db, "outbox")).length, queued(b)]).toEqual([1, [POLL]]);
    // The change that brings the row resolved elsewhere starts the flush, which marks the answer as sending before the screen reads.
    const taken = gate(b.f, "POST", answerOf(POLL), accepted(H, "answer", POLL));
    await b.session.changed(frame(sample(STQ, { seq: 1013, rev: 2, state: "read", stream: null, reason: { code: "read", text: "Read on iPad", at: "2026-11-07T22:20:08.000Z" } })));
    await until(() => sending(b).includes(POLL));
    expect(displayed(b).includes(STQ)).toBe(false);
    expect([...b.session.stream.departedSince(read)]).toEqual([STQ]);
    expect([...b.session.stream.departedSince(generation(b))]).toEqual([]);
    taken.open();
    await settle();
    expect([await recordsOf(b.db, "outbox"), sending(b)]).toEqual([[], [POLL]]);
  });

  // The route and its count of requests are the screen's (ui/App.tsx): here,
  // that each link is resolved for itself, and nothing of an earlier answer
  // is remembered for a tag hera did not know.
  it("eachLinkIsARequestOfItsOwn", async () => {
    const b = await following();
    expect(await b.session.resolveTag(POLL_TAG)).toEqual({ type: "item", id: POLL, tag: POLL_TAG });
    expect(await b.session.resolveTag(POLL_TAG)).toEqual({ type: "item", id: POLL, tag: POLL_TAG });
    b.f.on("GET", ITEMS, { status: 404, json: refusal("unknown_tag", "No item for that link.") });
    expect(await b.session.resolveTag("ffffffffffffffff")).toEqual({ type: "noItem" });
    expect(await b.session.resolveTag("ffffffffffffffff")).toEqual({ type: "noItem" });
    expect(sentTo(b.f, "GET", ITEMS).map((request) => request.query)).toEqual(["tag=ffffffffffffffff", "tag=ffffffffffffffff"]);
  });

  it("touchesReportPresenceAtMostEveryTenSecondsWhileInFront", async () => {
    const b = await bench();
    b.session.inputNoted();
    await b.clock.advance(30_000);
    b.session.setVisible(true);
    await settle();
    b.session.inputNoted();
    b.session.inputNoted();
    await b.clock.advance(10_000);
    b.session.inputNoted();
    // The reports go in one chain, so they reach hera in the order they were made, the leaving last.
    b.session.setVisible(false);
    await settle();
    expect(bodiesTo(b.f, PRESENCE)).toEqual([
      { foreground: true, touched_at: "2026-11-07T22:20:35.000Z" },
      { foreground: true, touched_at: "2026-11-07T22:20:45.000Z" },
      { foreground: false, touched_at: null },
    ]);
  });

  it("eachTickEndsTheStripAndTheFilterOnTime", async () => {
    const b = await following();
    b.session.stream.setFilter({ kinds: [], host: "andoria-08", group: null, riskyOnly: false });
    b.f.on("POST", readOf(POLL), accepted(H, "read", POLL));
    await b.session.flow.write({ type: "read" }, show(sample(POLL)));
    expect(b.session.flow.strip.get()?.text).toBe(POLL_READ);
    await b.clock.advance(3_000);
    b.session.tick(b.clock.now());
    expect([b.session.flow.strip.get(), b.session.stream.view.get().filter === null]).toEqual([null, false]);
    await b.clock.advance(597_000);
    b.session.tick(b.clock.now());
    expect(b.session.stream.view.get().filter).toBeNull();
    // A key or a pointer restarts the filter's idle clock.
    b.session.stream.setFilter({ kinds: [], host: "andoria-08", group: null, riskyOnly: false });
    await b.clock.advance(599_000);
    b.session.inputNoted();
    await b.clock.advance(1_000);
    b.session.tick(b.clock.now());
    expect(b.session.stream.view.get().filter).not.toBeNull();
    await b.clock.advance(599_000);
    b.session.tick(b.clock.now());
    expect(b.session.stream.view.get().filter).toBeNull();
  });

  // The Swift's strip goes when it names a Positron item. Here its text is
  // replaced, `Positron item` in the title's place, and it keeps its Undo
  // (the plan, Task 22: the purge).
  it("aPositronTitleLeavesTheStripWhenTheAppLeavesTheFront", async () => {
    const b = await following();
    b.f.on("POST", readOf(POSITRON), accepted(H, "read", POSITRON));
    b.f.on("POST", readOf(POLL), accepted(H2, "read", POLL));
    await b.session.flow.write({ type: "read" }, show(fetchedPositron()));
    expect(b.session.flow.strip.get()?.text).toBe("Marked read \u00B7 pos-train \u00B7 Undo");
    b.session.setVisible(false);
    expect(b.session.flow.strip.get()).toMatchObject({ text: "Marked read \u00B7 Positron item \u00B7 Undo", undoable: true, holdId: H });

    b.session.setVisible(true);
    await b.session.flow.write({ type: "read" }, show(sample(POLL)));
    b.session.setVisible(false);
    expect(b.session.flow.strip.get()?.text).toBe(POLL_READ);
  });

  it("aPositronItemReadAcrossAPurgeIsNotKept", async () => {
    const b = await following();
    const held = gate(b.f, "GET", wholeOf(POSITRON), { status: 200, json: { item: fetchedPositron("Shard 12 failed twice.") } });
    const reading = b.session.whole(POSITRON);
    await until(() => b.f.requests.length === 1);
    b.session.setVisible(false);
    b.session.setVisible(true);
    held.open();
    // The read began before the purge: its copy is not kept, though the page is in front again.
    expect((await reading).item).toBeNull();
    b.session.setVisible(false);
    expect((await b.session.whole(POSITRON)).item, "the cache holds no copy").toBeNull();
    // A read begun since is kept.
    b.session.setVisible(true);
    expect((await b.session.whole(POSITRON)).item?.withheld).toBe(false);
  });

  // A revocation ends the session: the copies the cache held go, and a whole
  // item read when hera revoked the device, whose reply comes back after, is
  // not kept.
  it("aRevocationLeavesThePositronCacheEmpty", async () => {
    const b = await following();
    b.f.on("GET", wholeOf(POSITRON), { status: 200, json: { item: fetchedPositron("Shard 12 failed twice.") } });
    expect((await b.session.whole(POSITRON)).item?.withheld).toBe(false);
    const held = gate(b.f, "GET", wholeOf(POSITRON), { status: 200, json: { item: fetchedPositron("Shard 12 failed twice.") } });
    const reading = b.session.whole(POSITRON);
    await until(() => b.f.requests.length === 2);
    const purges = b.session.purges.get();
    expect(b.locks.held("front").shared).toBe(1);
    void b.session.close();
    expect(b.session.purges.get()).toBe(purges + 1);
    await settle();
    // The voice has stopped: the tab holds no part of the device's presence, and says nothing of its leaving.
    expect([b.locks.held("front"), sentTo(b.f, "POST", PRESENCE)]).toEqual([{ exclusive: 0, shared: 0 }, []]);
    held.open();
    expect(await reading).toEqual({ item: null, live: false });
    expect(await b.session.whole(POSITRON)).toEqual({ item: null, live: false });
    expect(b.f.requests).toHaveLength(2);
  });

  // The Swift's strip goes at the purge; here its text is replaced (the test above).
  it("aPositronTitleLeavesTheFlowsLinesWhenTheAppLeavesTheFront", async () => {
    const b = await following();
    const held = gate(b.f, "POST", readOf(POSITRON), accepted(H, "read", POSITRON));
    const fetched = fetchedPositron();
    const marking = b.session.flow.write({ type: "read" }, show(fetched));
    await until(() => b.f.requests.length === 1);
    expect(await b.session.flow.answer(show(fetched), "1", null, "screen")).toEqual({ type: "refused", line: "Marked read \u00B7 pos-train \u00B7 Undo" });
    b.session.setVisible(false);
    expect(b.session.flow.strip.get()?.text).toBe("Marked read \u00B7 Positron item \u00B7 Undo");
    expect(await b.session.flow.answer(show(fetched), "1", null, "screen")).toEqual({ type: "refused", line: "Marked read \u00B7 Positron item \u00B7 Undo" });
    held.open();
    await marking;
  });

  it("aPositronItemReadWholeOutOfFrontIsNotKept", async () => {
    const b = await bench();
    await b.session.changed(page(STREAM));
    b.f.on("GET", wholeOf(POSITRON), { status: 200, json: { item: fetchedPositron("Shard 12 failed twice.") } });
    // The page shows the stored snapshot, withheld, where the Swift's `whole` gives it back.
    expect((await b.session.whole(POSITRON)).item).toBeNull();
    expect(b.session.stored(POSITRON)?.withheld).toBe(true);
    await live(b);
    expect((await b.session.whole(POSITRON)).item?.withheld).toBe(false);
  });

  it("localIsTheMarksTheStreamGot", async () => {
    const b = await following();
    expect([sending(b), queued(b)]).toEqual([[], []]);
    const posted = gate(b.f, "POST", answerOf(POLL), accepted(H, "answer", POLL));
    const swipe = b.session.swipeAnswer(show(sample(POLL)), "1", false);
    await until(() => b.f.requests.length === 1);
    expect(sending(b)).toEqual([POLL]);
    expect(b.session.local.get().sendingLines.get(POLL)).toBe("Sending 1");
    posted.open();
    await swipe;
    expect(sending(b), "held, its receipt not yet final").toEqual([POLL]);
    const answerId = String(bodiesTo(b.f, answerOf(POLL))[0]!.answer_id);
    await b.clock.advance(4_000);
    await b.session.changed(page([sample(POLL, { seq: 1013, rev: 2, state: "answered", stream: null,
      answer: answerOfDevice(answerId, { state: "recorded", code: null, text: RECORDED, at: null }) })], { holds: [hold(H, "answer", POLL, "applied")] }));
    expect(sending(b)).toEqual([]);
  });

  it("anItemOpenedLosesItsUnopenedDotAtOnce", async () => {
    const b = await following();
    const row = (): boolean => presentRow(sample(POLL), b.session.local.get(), T0, "UTC").unopened;
    expect([row(), b.session.local.get().opened.has(POLL)]).toEqual([true, false]);
    const updates = generation(b);
    const marking = b.session.markOpened(POLL);
    expect([row(), b.session.local.get().opened.has(POLL)], "no sync comes between").toEqual([false, true]);
    expect(generation(b)).toBe(updates + 1);
    await marking;
    expect(await requested(b.db.transaction("marks").objectStore("marks").getAllKeys())).toEqual(["opened:" + POLL]);
    expect(b.f.requests, "nothing goes to hera").toEqual([]);
    await b.session.markOpened(POLL);
    expect([b.session.local.get().opened.has(POLL), generation(b)], "opening it again changes nothing").toEqual([true, updates + 1]);
    // A page opened later reads the mark at its start, and one opened once the mark's 30 days are over finds none.
    const reopened = await bench({ db: b.db });
    expect(reopened.session.local.get().opened.has(POLL)).toBe(true);
    const later = new TestClock(T0 + 30 * 86_400_000 + 1);
    const aged = await bench({ db: b.db, clock: later });
    expect([aged.session.local.get().opened.has(POLL), await recordsOf(b.db, "marks")]).toEqual([false, []]);
  });

  // The chats of a pairing (the chat plan's Task 13).

  it("expiredMessagesGoBackToTheirChats", async () => {
    const chat = sample(TALK), keep = waitingMessage(chat, "Migrate it.", T0 - 700_000);
    // No screen shows the chat: the message goes into its stored draft, at the flush the page's coming to the front begins.
    const closed = await bench({ prepare: keep });
    expect(await recordsOf(closed.db, "outbox")).toHaveLength(1);
    await live(closed);
    expect([await recordsOf(closed.db, "outbox"), await new DraftStore(closed.db).get(TALK)]).toEqual([[], "Migrate it."]);

    // A screen shows it: the message goes into its composer.
    const open = await bench({ prepare: keep });
    const model = open.session.openChat(chat);
    await live(open);
    expect([await recordsOf(open.db, "outbox"), view(model).draft, view(model).line]).toEqual([[], "Migrate it.", NOT_SENT]);
    expect([...closed.f.requests, ...open.f.requests].filter((request) => request.path !== PRESENCE)).toEqual([]);
  });

  // The Swift's third part expects the text gone once the app has left the
  // front, and so it is here: what the flow keeps for the next composer of a
  // Positron chat goes at a purge (the plan's decision 8 and J47; W7's Task
  // 20, before which this client's flow kept it through one). A chat opened
  // while the page is hidden takes nothing, as the Swift's does, and has
  // nothing back once the page is visible again.
  it("aQueuedMessageOfAChatThatTurnsPositronGoesBackToItsComposerAndIsNeverSent", async () => {
    // The chat as its row gave it, and as hera holds it since it turned: every change to an item raises its `rev` (C1.1).
    const chat = sample(TALK), turned = sample(TALK, { positron: true, rev: 2 });
    // A page that keeps the message, and the sync that brings the chat's Positron snapshot: the cache's write of it first, as the engine makes it.
    const turns = async (): Promise<Bench> => {
      const b = await bench({ prepare: waitingMessage(chat, "Migrate it.", T0 - 5_000) });
      b.f.on("GET", wholeOf(TALK), { status: 200, json: { item: turned } });
      b.f.on("GET", chatOf(TALK), fixturePage());
      return b;
    };
    // The page comes to the front: the sync's page is written and reported before the engine is live, and only then is the outbox flushed.
    const synced = async (b: Bench): Promise<void> => {
      b.session.setVisible(true);
      b.session.connectionChanged("syncing", CONNECTION);
      await cached(b, 1009, turned);
      await b.session.changed(page([withheldForm(turned)]));
      b.session.connectionChanged("live", CONNECTION);
      await settle();
    };
    const nothingStoredOrSent = async (b: Bench): Promise<boolean> => (await recordsOf(b.db, "outbox")).length === 0
      && (await new DraftStore(b.db).get(TALK)) === null && b.session.stored(TALK)?.positron === true && sentTo(b.f, "POST", chatOf(TALK)).length === 0;

    const open = await turns();
    const model = open.session.openChat(chat);
    await synced(open);
    await until(() => view(model).draft === "Migrate it.");
    expect([view(model).line, view(model).navigationTitle]).toEqual([NOT_SENT, "Positron item"]);
    expect(open.session.flow.strip.get()).toMatchObject({ text: NOT_SENT, undoable: false });
    expect(await nothingStoredOrSent(open)).toBe(true);

    const closed = await turns();
    await synced(closed);
    expect(closed.session.flow.strip.get()?.text).toBe(NOT_SENT);
    expect(await nothingStoredOrSent(closed)).toBe(true);
    const late = await opened(closed, closed.session.stored(TALK)!);
    expect([view(late).draft, view(late).line]).toEqual(["Migrate it.", NOT_SENT]);
    expect(await nothingStoredOrSent(closed)).toBe(true);

    const purged = await turns();
    await synced(purged);
    expect(purged.session.flow.strip.get()?.text).toBe(NOT_SENT);
    purged.session.setVisible(false);
    const gone = await opened(purged, purged.session.stored(TALK)!);
    expect([view(gone).draft, view(gone).line]).toEqual(["", null]);
    expect(await nothingStoredOrSent(purged)).toBe(true);
    // Shown again, the chat is read, and nothing comes back to it: the purge took what the flow kept for the chat's next composer
    // (the plan's decision 8 and J47, built by W7's Task 20; the Swift's flow lets it go there too).
    purged.session.setVisible(true);
    await settle();
    expect([view(gone).draft, view(gone).line, view(gone).listed]).toEqual(["", null, true]);
    expect(await nothingStoredOrSent(purged)).toBe(true);
  });

  // The Swift's three answers. The first is corrected by Chat opened on its
  // item. The second, the steward's question, is corrected by `D-n undo` of
  // the decision it led to, which goes through the session's history: the
  // history's model is handed the session's own way of noting a correction
  // (W5's Task 22). The third is past its ten minutes.
  it("chatOpenedAndADecisionUndoneCorrectAFullSwipeWithinTenMinutes", async () => {
    const b = await following();
    const H3 = "9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a";
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    b.f.on("POST", answerOf(STQ), accepted(H3, "answer", STQ));
    b.f.on("POST", answerOf(MENU), accepted(H2, "answer", MENU));
    for (const [id, key] of [[POLL, "1"], [STQ, "A"], [MENU, "1"]] as const) expect((await b.session.swipeAnswer(show(sample(id)), key, true)).type).toBe("held");
    await b.session.chatOpenedOn(POLL);
    // The steward's question as it left the stream: answered A, which led to the decision D-3 (the sample history-decision's answer and reason).
    const decided = item("history-decision");
    // The History names its steward, as hera serves it: the test's row of it in the stream does not (`listable`).
    const left = sample(STQ, { stream: null, state: "answered", seq: 1013, rev: 2, reason: decided.reason, answer: decided.answer, asker: item("steward-ready").asker });
    b.f.on("POST", "/v1/decisions/ingest-steward/D-3/undo", accepted(H3, "undo-decision", STQ));
    expect((await b.session.history.undoDecision(left)).type).toBe("held");
    await b.clock.advance(601_000);
    await b.session.chatOpenedOn(MENU);
    expect(Object.fromEntries((await logged(b)).map((record) => [record.item_id, record.corrected]))).toEqual({ [POLL]: true, [STQ]: true, [MENU]: false });
  });

  // The web has no read of a chat that gives its line: a chat's screen is
  // opened on its item, and the chat of a session is asked for by
  // `startChat`, which comes with the line to show: hera's refusal as it
  // stands, or the connection's line when no answer came.
  it("aChatHeraDoesNotGiveComesWithTheLineToShow", async () => {
    const b = await following();
    const unknown = "chat:0f0e0d0c-1793000000", conductors = "chat:0d1e2c3f-1793990000";
    b.f.on("GET", wholeOf(unknown), { status: 404, json: refusal("not_found", "Item not found.") });
    b.f.on("POST", "/v1/chats", { status: 422, json: refusal("chat_unavailable", "Chat with this session at its terminal for now.") });
    expect(await b.session.startChat("0f0e0d0c-1793000000")).toEqual({ chatId: null, line: "Chat with this session at its terminal for now." });
    b.f.on("POST", "/v1/chats", { fail: true });
    expect(await b.session.startChat("0f0e0d0c-1793000000")).toEqual({ chatId: null, line: OFFLINE_SINCE });

    b.f.on("POST", "/v1/chats", { status: 200, json: { chat_id: conductors, created: true } });
    b.f.on("GET", wholeOf(conductors), { status: 200, json: { item: item("chat-discussion", { id: conductors }) } });
    const found = await b.session.startChat("0d1e2c3f-1793990000");
    expect(found).toEqual({ chatId: conductors, line: null });
    expect((await b.session.whole(conductors)).item?.id).toBe(conductors);
    expect((await b.session.whole(unknown)).item).toBeNull();
    expect(bodiesTo(b.f, "/v1/chats").at(-1)).toEqual({ session: "0d1e2c3f-1793990000", write_id: A_WRITE_ID });
  });

  // Its conductor's chat: one that hera opens and no sync has brought is
  // read whole from hera, and a draft kept of it outlives the start's prune.
  // Its lines on a context kept offline have no counterpart.
  it("aWholeItemKeepsItsContextOfflineAndAConductorsChatIsStored", async () => {
    const b = await following();
    const conductors = "chat:0d1e2c3f-1793990000";
    b.f.on("POST", "/v1/chats", { status: 200, json: { chat_id: conductors, created: true } });
    b.f.on("GET", wholeOf(conductors), { status: 200, json: { item: item("chat-discussion", { id: conductors }) } });
    const opens = await b.session.startChat("0d1e2c3f-1793990000");
    expect(opens.chatId).toBe(conductors);
    expect(b.session.stored(conductors)).toBeNull();
    expect((await b.session.whole(conductors)).item?.id).toBe(conductors);
    await new DraftStore(b.db).set(conductors, "Status?", { positron: false });
    // The page opens again on the same database: the session's start prunes its stores.
    const again = await bench({ db: b.db });
    expect(await new DraftStore(again.db).get(conductors)).toBe("Status?");
  });

  // The Swift's `items(ids:)` is `stored` here, asked id by id.
  it("itemsComeInTheirOrderAndEachChatHasOneModel", async () => {
    const b = await following();
    expect([MENU, "qna:000000000000", POLL].map((id) => b.session.stored(id)?.id ?? null)).toEqual([MENU, null, POLL]);
    const chat = b.session.openChat(sample(TALK));
    expect(b.session.openChat(sample(TALK))).toBe(chat);
    expect(b.session.openChat(sample(PROSE_PAGE))).not.toBe(chat);
  });

  it("aClosedChatsModelGoesOnceNoHoldOfItsIsPending", async () => {
    const b = await following();
    b.f.on("GET", chatOf(TALK), fixturePage());
    b.f.on("POST", chatOf(TALK), accepted(H, "message", TALK));
    const chat = sample(TALK);
    const first = b.session.openChat(chat);
    b.session.closeChat(TALK);
    expect(b.session.chatModel(TALK), "no hold pending: it goes at once").toBeNull();

    const second = await opened(b, chat);
    expect(second).not.toBe(first);
    second.typed("Migrate it.");
    await second.send(tapOn(second));
    expect(b.session.flow.strip.get()?.text).toBe(TO_WORKER);
    b.session.closeChat(TALK);
    expect(b.session.openChat(chat), "its hold is pending: it stays, and opening it again keeps it").toBe(second);
    b.session.closeChat(TALK);
    b.session.openChat(sample(PROSE_PAGE));
    expect(b.session.chatModel(TALK)).toBe(second);
    await b.clock.advance(4_000);
    await b.session.changed(page(STREAM, { holds: [hold(H, "message", TALK, "applied")] }));
    expect(b.session.chatModel(TALK)).toBeNull();
  });

  it("aChatOnTwoScreensKeepsItsModelUntilBothHaveClosed", async () => {
    const b = await following();
    const chat = sample(TALK);
    const model = b.session.openChat(chat);
    expect(b.session.openChat(chat), "both screens take the one model").toBe(model);
    b.session.closeChat(TALK);
    expect(b.session.chatModel(TALK), "the other screen still shows the chat").toBe(model);
    b.session.closeChat(TALK);
    expect(b.session.chatModel(TALK), "both have closed, and no hold of its is pending").toBeNull();
  });

  // The Swift's note m-3000, which it puts into its store beside the change,
  // has no counterpart: no store holds a message, and a model is handed only
  // what a change brings.
  it("aChangeReReadsOnlyTheChatsItNames", async () => {
    const b = await following();
    b.f.on("GET", chatOf(TALK), fixturePage());
    const named = await opened(b, sample(TALK)), other = await opened(b, sample(PROSE_PAGE));
    expect([listed(named), listed(other)]).toEqual([FIXTURE_MESSAGES, []]);
    const handed = vi.spyOn(other, "changed");
    await b.session.changed(change({ messages: [ARCHIVE_MIGRATED] }));
    await settle();
    expect(listed(named)).toEqual([...FIXTURE_MESSAGES, "m-2000"]);
    expect([listed(other), handed.mock.calls], "a change that names neither its item nor its messages leaves it as it was").toEqual([[], []]);
    // hera was asked for the named chat once, as it opened, and never for the other.
    expect(b.f.requests.filter((request) => request.method === "GET").map((request) => request.path)).toEqual([chatOf(TALK)]);
  });

  it("aChangeClearsTheOfflineLineOfAChatItDoesNotName", async () => {
    const b = await following();
    b.f.on("GET", chatOf(TALK), chatPage(rawMessagesOf(TALK)));
    const chat = await opened(b, sample(TALK));
    const before = listed(chat);
    b.session.connectionChanged("backoff", CONNECTION);
    await chat.resend("4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", tapOn(chat));
    expect(view(chat).line).toBe("Offline \u00B7 last synced 22:20");
    const handed = vi.spyOn(chat, "changed");
    await b.session.changed(change({ messages: [noteOf(ARCHIVE)] }));
    expect(view(chat).line).toBeNull();
    expect([listed(chat), handed.mock.calls], "a change that names neither its item nor its messages gives it none").toEqual([before, []]);
  });

  // As: read again. No store holds the messages a resync could empty: the chat reads them from hera again.
  it("anOpenChatIsRefilledAfterAResync", async () => {
    const b = await following();
    let reads = 0;
    b.f.on("GET", chatOf(TALK), () => {
      reads += 1;
      return reads === 1 ? fixturePage() : chatPage(rawMessagesOf(TALK));
    });
    const chat = await opened(b, sample(TALK));
    expect(listed(chat)).toEqual(FIXTURE_MESSAGES);
    await b.session.changed(change({ resynced: true, items: STREAM.map((one) => one.id), snapshots: STREAM }));
    await until(() => listed(chat).includes("m-1000"));
    expect(readsOf(b, TALK)).toBe(2);
  });

  it("everyOpenChatGetsItsMessagesAfterEachChange", async () => {
    const b = await following();
    b.f.on("GET", chatOf(TALK), fixturePage());
    const chat = await opened(b, sample(TALK));
    expect(listed(chat)).toEqual(FIXTURE_MESSAGES);
    await b.session.changed(change({ messages: [ARCHIVE_MIGRATED] }));
    expect(listed(chat)).toEqual([...FIXTURE_MESSAGES, "m-2000"]);
  });
});

describe("DialogAppContractTests.swift", () => {
  // As `shows`: a screen pushes a chat, and a chat reads Positron text, only while the page may show it.
  it("aChatMayBePushedOnlyInFront", async () => {
    const b = await bench();
    expect(b.session.shows.get()).toBe(false);
    b.session.setVisible(true);
    expect(b.session.shows.get()).toBe(true);
    b.session.setVisible(false);
    expect(b.session.shows.get()).toBe(false);
    b.session.setVisible(true);
    expect([b.session.shows.get(), b.session.holdsText]).toEqual([true, true]);
  });

  // The seven others are the app's part of the dialog, each on the app as a
  // whole (W7, Task 2): an `InboxApp` of test/support/app.ts over a scripted
  // hera, paired as the device, visible, whose first sync served the sample
  // dialog-basic and whose stream is open. The flow is the one the app made
  // for its session (`app.session`), a sync is the engine's own, and what a
  // sync brings is a frame of the app's stream, where the Swift asks its
  // fake for a sync by a network change. The app is hidden where the Swift's
  // is sent to the background, and hera's revocation is the 403 its sync
  // meets. What each rule is on the flow alone is flowText.test.ts's.
  const DIALOG = JSON.parse(fixture("dialog-basic")) as { events: { seq: number; item: string }[]; counts: unknown; health: unknown };
  // dialog-basic's risky permission dialog, ingest-worker-2's, whose Chat is No, then chat.
  const DIALOG_PERMISSION = "qna:4e7a1c9b0d2f";
  const NOT_SENT = "Not sent \u00B7 Send";
  const itemReply = (id: string): string => "/v1/items/" + id + "/reply";
  const itemChat = (id: string): string => "/v1/items/" + id + "/chat";
  const apps: InboxApp[] = [];
  afterEach(() => {
    for (const app of apps.splice(0)) app.setVisible(false);
  });

  // The Swift's `launched` and its first `networkChanged`, or `foreground`.
  async function launched(): Promise<{ b: AppBench; app: InboxApp; session: InboxSession }> {
    const b = await appBench();
    await pairedAs(b, DEVICE, { privateKey: await scalarOneKey(), point: GENERATOR_B64URL });
    b.f.on("GET", "/v1/sync", { status: 200, json: syncPage({ events: DIALOG.events.map((entry) => itemEvent(entry.seq, entry.item)), next: 1011, head: 1011,
      counts: DIALOG.counts, health: DIALOG.health }) });
    const app = makeApp(b);
    apps.push(app);
    await app.start(true);
    await settle();
    const session = app.session.get();
    if (session === null || app.syncState.get().name !== "live") throw new Error("the app did not open live");
    return { b, app, session };
  }

  // The item `id` as the app's session holds it, which the test needs there.
  function storedBy(session: InboxSession, id: string): Item {
    const stored = session.stored(id);
    if (stored === null) throw new Error("the session holds no item " + id);
    return stored;
  }

  // A Positron item once its text is fetched: with the text set of the sample `positron-text` (the Swift's `withText`).
  function withText(withheld: Item): Item {
    const text = JSON.parse(fixture("positron-text")) as { title: string; ask: string; options: Item["options"] };
    return { ...withheld, withheld: false, ask: text.ask, options: text.options, asker: { ...withheld.asker, title: text.title } };
  }

  // Holds every POST to `path` until `open` is called, then has hera take each as the hold H of `op` on `target`,
  // under the message id the request carried: a test acts while the call is out.
  function heldCall(b: AppBench, path: string, op: string, target: string): { open: () => void; out: () => Promise<void> } {
    let open: () => void = () => {};
    const opened = new Promise<void>((resolve) => {
      open = resolve;
    });
    b.f.on("POST", path, (request) => opened.then(() => accepted(H, op, target, { message_id: bodyOf(request).message_id })));
    return { open: () => open(), out: () => until(() => sentTo(b.f, "POST", path).length === 1) };
  }

  // The words `words` in no record of any of the nine stores of `b`.
  async function inNoStore(b: AppBench, words: string): Promise<void> {
    for (const name of STORES) expect(JSON.stringify(await requested(b.db.transaction(name).objectStore(name).getAll())), name).not.toContain(words);
  }

  // The frame of the stream that brings dialog-basic's poll with this device's answer `answerId` of the path `path`, held.
  function pollAnsweredBy(answerId: string, path: string, text: string | null): string {
    return sseOf(itemEvent(1012, "c17-poll-r6", { answer: answerOfDevice(answerId, { state: "held", code: null, text: null, at: null }, { path, choice: null, text }) }));
  }

  it("aReplyHeraTookWhileTheCallWasLostClearsItsDraftInTheApp", async () => {
    const { b, session } = await launched();
    const flow = session.flow;
    b.f.on("POST", itemReply(POLL), { fail: true });
    expect(await flow.reply(show(storedBy(session, POLL)), "Both, one migration.")).toEqual({ type: "refused", line: NOT_SENT });
    const kept = flow.sheetDrafts.get().get(POLL);
    expect([kept?.text, flow.marks.get().sending.has(POLL)]).toEqual(["Both, one migration.", false]);
    // hera took it all the same: the app's stream brings the item with the Reply, under the message id the draft keeps.
    b.streams[0]!.push(pollAnsweredBy(kept!.messageId, "text", "Both, one migration."));
    await settle();
    expect(session.stored(POLL)?.answer?.answer_id).toBe(kept!.messageId);
    expect([flow.sheetDrafts.get().get(POLL), await new DraftStore(b.db).get(POLL)]).toEqual([undefined, null]);
  });

  // The read is the flow's own call here, `GET /v1/items/{id}`, through the
  // app's client. No store keeps a context (7.3), so where the Swift reads
  // the store's context before and after, the cache's snapshot has none
  // either time.
  it("itemChangedHasTheAppReadTheItemAgain", async () => {
    const { b, session } = await launched();
    const flow = session.flow, stored = storedBy(session, POLL);
    const again = { ...(JSON.parse(fixture("c17-poll-r6")) as Record<string, unknown>), rev: stored.rev + 1, context: "The item as it now stands." };
    b.f.on("POST", itemReply(POLL), { status: 409, json: refusal("item_changed", "Item changed: look again.") });
    b.f.on("GET", wholeOf(POLL), { status: 200, json: { item: again } });
    expect((await b.cache.item(POLL))?.context).toBeNull();
    expect(await flow.reply(show(stored), "Both, one migration.")).toEqual({ type: "refused", line: "Item changed: look again." });
    expect(sentTo(b.f, "GET", wholeOf(POLL)).map(keyId)).toEqual([DEVICE + ".sig"]);
    expect((await b.cache.item(POLL))?.context).toBeNull();
    expect(flow.sheetDrafts.get().get(POLL)?.text).toBe("Both, one migration.");
  });

  it("aLostChatAboutThisHeraTookIsLearnedInTheApp", async () => {
    const { b, session } = await launched();
    const flow = session.flow;
    b.f.on("POST", itemChat(POLL), { fail: true });
    expect((await flow.heldChat(show(storedBy(session, POLL)), null, false)).result).toEqual({ type: "refused", line: NOT_SENT });
    expect([[...flow.itemsToWatch], flow.marks.get().sending.has(POLL), flow.sheetDrafts.get().get(POLL)]).toEqual([[POLL], false, undefined]);
    // The app's stream shows that hera took it, under the id the lost call carried.
    b.streams[0]!.push(pollAnsweredBy(String(bodiesTo(b.f, itemChat(POLL))[0]?.message_id), "chat", null));
    await settle();
    expect([...flow.itemsToWatch]).toEqual([]);
  });

  it("aPositronReplyDraftGoesWhenTheAppLeavesTheFront", async () => {
    const { b, app, session } = await launched();
    const flow = session.flow, drafts = new DraftStore(b.db);
    b.f.on("POST", itemReply(POSITRON), { status: 503, json: refusal("host_unreachable", "hera unreachable: answer when it is back.") });
    expect(await flow.reply(show(withText(storedBy(session, POSITRON))), "Both.")).toEqual({ type: "refused", line: "hera unreachable: answer when it is back." });
    expect([flow.sheetDrafts.get().get(POSITRON)?.positron, flow.sheetDrafts.get().get(POSITRON)?.text, await drafts.get(POSITRON)]).toEqual([true, "Both.", null]);
    await inNoStore(b, "Both.");
    app.setVisible(false);
    expect([flow.sheetDrafts.get().size, await drafts.get(POSITRON)]).toEqual([0, null]);
  });

  it("aPositronNoThenChatsTextAndTitleGoAtBackground", async () => {
    const { b, app, session } = await launched();
    const flow = session.flow, drafts = new DraftStore(b.db);
    const positron: Item = { ...storedBy(session, DIALOG_PERMISSION), positron: true };
    const held = heldCall(b, itemChat(DIALOG_PERMISSION), "chat", DIALOG_PERMISSION);
    const chatting = flow.heldChat(show(positron), "Skip the slow ones.", false);
    await held.out();
    expect(flow.strip.get()?.text).toBe("No, then chat \u00B7 ingest-worker-2 \u00B7 Undo");
    expect([flow.sheetDrafts.get().get(DIALOG_PERMISSION)?.positron, await drafts.get(DIALOG_PERMISSION)]).toEqual([true, null]);
    await inNoStore(b, "Skip the slow ones.");
    app.setVisible(false);
    expect(flow.sheetDrafts.get().size).toBe(0);
    expect((await flow.heldChat(show(positron), "x", false)).result).toEqual({ type: "refused", line: "No, then chat \u00B7 Undo" });
    held.open();
    await chatting;
  });

  it("aRevocationEmptiesTheSheetDrafts", async () => {
    const { b, app, session } = await launched();
    const flow = session.flow;
    flow.keepTyping("Both.", storedBy(session, POLL), "reply");
    await settle();
    expect(flow.sheetDrafts.get().get(POLL)?.text).toBe("Both.");
    // hera revokes the device: the stream ends, and the sync after it is refused.
    b.f.on("GET", "/v1/sync", { status: 403, json: refusal("device_revoked", "This device was revoked.") });
    b.streams[0]!.end();
    await b.clock.advance(1_000);
    expect([app.phase.get(), app.session.get(), flow.sheetDrafts.get().size]).toEqual(["unpaired", null, 0]);
    await inNoStore(b, "Both.");
  });

  // Changed by the plan and noted, as an answer's is: the strip stays, with
  // its Undo, and reads without the title, where the Swift's strip goes.
  it("aPositronReplysTitleLeavesItsLinesAtBackground", async () => {
    const { b, app, session } = await launched();
    const flow = session.flow, positron = withText(storedBy(session, POSITRON));
    const held = heldCall(b, itemReply(POSITRON), "reply", POSITRON);
    const replying = flow.reply(show(positron), "Retry it.");
    await held.out();
    expect(flow.strip.get()?.text).toBe("Replied \u00B7 pos-train \u00B7 Undo");
    expect(await flow.reply(show(positron), "x")).toEqual({ type: "refused", line: "Replied \u00B7 pos-train \u00B7 Undo" });
    app.setVisible(false);
    expect(flow.strip.get()).toMatchObject({ text: "Replied \u00B7 Undo", undoable: true });
    expect(await flow.reply(show(positron), "x")).toEqual({ type: "refused", line: "Replied \u00B7 Undo" });
    held.open();
    await replying;
  });
});

// The Mac's purge of Positron text after ten idle minutes was every device's
// here (section 8) until J208 (John's choice of 2026-12-09, "Never drop it
// while visible"): a page on screen now keeps its text however long he makes
// no input, and a page's front is its visibility. What is left
// of the front, a page that is hidden and shown again, is held below.
describe("MacFrontTests.swift", () => {
  // Coming to the front is John's doing: the text may show again. And no
  // idle clock runs from it: ten minutes after the page was shown again,
  // and long after, nothing is purged.
  it("comingToTheFrontLetsTheTextBackAndNoIdleClockRunsFromIt", async () => {
    const b = await bench();
    b.session.setVisible(true);
    await b.clock.advance(600_000);
    b.session.tick(b.clock.now());
    expect(b.session.holdsText).toBe(true);
    b.session.setVisible(false);
    expect(b.session.holdsText).toBe(false);
    b.session.setVisible(true);
    expect([b.session.holdsText, b.session.shows.get()]).toEqual([true, true]);
    const purges = b.session.purges.get();
    for (const ms of [599_000, 1_000, 3_600_000]) {
      await b.clock.advance(ms);
      b.session.tick(b.clock.now());
      expect([b.session.holdsText, b.session.purges.get()], String(ms)).toEqual([true, purges]);
    }
  });
});

describe("one session for a pairing: one read of an item serves every asker (the ruling R1 of 2026-11-20)", () => {
  // hera's answer to the whole read of the poll at `rev`.
  const wholePoll = (rev: number): Scripted => ({ status: 200, json: { item: item("c17-poll", { rev }) } });
  const reads = (b: Bench, id: string = POLL): number => sentTo(b.f, "GET", wholeOf(id)).length;
  const REV = sample(POLL).rev;

  it("twoAskersAtOnceAndAnAskerAfterTheReadLandedAreServedByOneRead", async () => {
    const b = await following();
    const g = gate(b.f, "GET", wholeOf(POLL), wholePoll(REV));
    // The item's screen and the questions pinned over a chat ask at one opening.
    const first = b.session.whole(POLL), second = b.session.whole(POLL);
    await settle();
    g.open();
    const [a, c] = await Promise.all([first, second]);
    expect([a.item?.context, c.item?.context, a.live]).toEqual([item("c17-poll").context, item("c17-poll").context, true]);
    expect(reads(b), "the read that was out served both").toBe(1);
    // The screen made anew for the next opening asks again: nothing has said that the item changed.
    expect((await b.session.whole(POLL)).item?.context).toBe(item("c17-poll").context);
    expect(reads(b)).toBe(1);
  });

  it("theReadForAPathsTagServesTheScreenThatOpensOnIt", async () => {
    const b = await following();
    // A chat hera has just opened, of which the session holds no snapshot yet: its tag is read from hera, and then its screen asks for it whole.
    const chat = item("c17-poll", { id: "chat:de0e0003-1794100000", tag: "0a0b0c0d0e0f0a0b" });
    b.f.on("GET", wholeOf(chat.id), { status: 200, json: { item: chat } });
    expect(await b.session.tagOf(chat.id)).toEqual({ tag: chat.tag, line: null });
    expect((await b.session.whole(chat.id)).item?.id).toBe(chat.id);
    expect(reads(b, chat.id), "the chat's item was read once at its opening").toBe(1);
  });

  it("anEventAboveTheCopyAMarkAndAResyncEachEndIt", async () => {
    const b = await following();
    // hera serves the item at the rev of the snapshot the session holds, and one above it where that snapshot is marked: the version that could not be read.
    b.f.on("GET", wholeOf(POLL), () => {
      const stored = b.session.stored(POLL);
      return wholePoll((stored?.rev ?? REV) + (stored?.superseded === true ? 1 : 0));
    });
    await b.session.whole(POLL);
    // The stream's frame of the item at the copy's own rev says nothing new.
    await b.session.changed(frame(sample(POLL, { seq: 2001 })));
    await b.session.whole(POLL);
    expect(reads(b)).toBe(1);
    // A later version of the item: the copy is read again, and the new one kept.
    await b.session.changed(frame(sample(POLL, { seq: 2002, rev: REV + 1 })));
    expect((await b.session.whole(POLL)).item?.rev).toBe(REV + 1);
    await b.session.whole(POLL);
    expect(reads(b)).toBe(2);
    // hera's latest word of the item could not be read: the item is marked, and its copy is not what hera holds.
    await b.session.changed(change({ items: [POLL], unread: [POLL] }));
    expect((await b.session.whole(POLL)).item?.rev, "the copy read after the mark stands above the marked snapshot").toBe(REV + 2);
    expect(reads(b)).toBe(3);
    // A resync replaces what the session held.
    await b.session.whole(POLL);
    expect(reads(b)).toBe(3);
    await b.session.changed(page(STREAM, { resynced: true }));
    await b.session.whole(POLL);
    expect(reads(b)).toBe(4);
  });

  it("heraNoLongerHeardThePageHiddenAndAPurgeEachEndEveryCopy", async () => {
    const b = await following();
    b.f.on("GET", wholeOf(POLL), wholePoll(REV));
    await b.session.whole(POLL);
    // hera is lost and heard anew: an event may have been missed meanwhile.
    b.session.connectionChanged("connecting", CONNECTION);
    b.session.connectionChanged("live", CONNECTION);
    await b.session.whole(POLL);
    expect(reads(b)).toBe(2);
    // The page leaves the front, where every screen lets its copies go (C1.6; item/copies.ts), and comes back.
    b.session.setVisible(false);
    b.session.setVisible(true);
    await b.session.whole(POLL);
    expect(reads(b)).toBe(3);
    // A purge by itself.
    b.session.purge();
    await b.session.whole(POLL);
    expect(reads(b)).toBe(4);
    await b.session.whole(POLL);
    expect(reads(b)).toBe(4);
  });

  // W7's Task 14 (the read-limit review's minor): an event that could not
  // be read may name no item, and then nothing says which item hera changed.
  // The engine counts each (net/sync.ts), and the session is told the count
  // at each change of it (app/inboxApp.ts): a rise ends every copy, and a
  // read that was out when it came leaves none.
  it("anEventThatCannotBeReadEndsEveryHeldCopy", async () => {
    const b = await following();
    b.f.on("GET", wholeOf(POLL), wholePoll(REV));
    b.f.on("GET", wholeOf(MENU), { status: 200, json: { item: sample(MENU, { context: "THE MENU'S CONTEXT" }) } });
    await b.session.whole(POLL);
    await b.session.whole(MENU);
    await b.session.whole(POLL);
    await b.session.whole(MENU);
    expect([reads(b), reads(b, MENU)], "each copy that landed is given again").toEqual([1, 1]);
    // The engine passed over one event: every copy ends, since the event names none.
    b.session.couldNotRead(1);
    await b.session.whole(POLL);
    await b.session.whole(MENU);
    expect([reads(b), reads(b, MENU)]).toEqual([2, 2]);
    // The same count told again says nothing new, and the copies read since stand.
    b.session.couldNotRead(1);
    await b.session.whole(POLL);
    expect(reads(b)).toBe(2);
    // A read that is out when the next comes leaves no copy.
    b.session.connectionChanged("connecting", CONNECTION);
    b.session.connectionChanged("live", CONNECTION);
    const g = gate(b.f, "GET", wholeOf(POLL), wholePoll(REV));
    const out = b.session.whole(POLL);
    await settle();
    b.session.couldNotRead(2);
    g.open();
    expect((await out).item?.id).toBe(POLL);
    await b.session.whole(POLL);
    expect(reads(b), "the read begun before the event left no copy").toBe(4);
    // A count that falls, as a resync sets it, ends nothing by itself; the rise after it does.
    await b.session.whole(POLL);
    b.session.couldNotRead(0);
    await b.session.whole(POLL);
    expect(reads(b)).toBe(4);
    b.session.couldNotRead(1);
    await b.session.whole(POLL);
    expect(reads(b)).toBe(5);
  });

  // The review of the merge, M1: the two edges of the connection, each by
  // itself, since the case above crosses both before it asks. hera heard no
  // longer: the copies go at that edge, so an asker that comes before hera is
  // heard anew is given no copy read before it.
  it("heraHeardNoLongerEndsEveryCopyByItself", async () => {
    const b = await following();
    b.f.on("GET", wholeOf(POLL), wholePoll(REV));
    await b.session.whole(POLL);
    await b.session.whole(POLL);
    expect(reads(b)).toBe(1);
    b.session.connectionChanged("backoff", CONNECTION);
    expect(await b.session.whole(POLL)).toMatchObject({ live: false, item: { id: POLL } });
    expect(reads(b), "the copy read while hera was heard went as hera was lost").toBe(2);
  });

  // And hera heard anew: a read begun while hera was not heard, which lands
  // once it is, began before an event that may have been missed, so it
  // leaves no copy though it landed while hera was heard. Only the forget at
  // this edge says so: the edge before it had no read to spoil.
  it("heraHeardAnewEndsEveryCopyAndAReadBegunBeforeItByItself", async () => {
    const b = await following();
    b.session.connectionChanged("backoff", CONNECTION);
    const g = gate(b.f, "GET", wholeOf(POLL), wholePoll(REV));
    const out = b.session.whole(POLL);
    await settle();
    expect(reads(b)).toBe(1);
    b.session.connectionChanged("live", CONNECTION);
    g.open();
    expect(await out).toMatchObject({ live: true, item: { id: POLL } });
    await b.session.whole(POLL);
    expect(reads(b), "the read that began before hera was heard anew left no copy").toBe(2);
    // The read made since is kept, as any is.
    await b.session.whole(POLL);
    expect(reads(b)).toBe(2);
  });

  it("aCopyThatCameWhileHeraWasNotHeardIsNotKept", async () => {
    const b = await following();
    const g = gate(b.f, "GET", wholeOf(POLL), wholePoll(REV));
    const out = b.session.whole(POLL);
    await settle();
    b.session.connectionChanged("connecting", CONNECTION);
    g.open();
    expect(await out).toMatchObject({ live: false, item: { id: POLL } });
    b.session.connectionChanged("live", CONNECTION);
    await b.session.whole(POLL);
    expect(reads(b), "the screen that took it reads again once hera is heard, and so does the session").toBe(2);
  });

  it("aWriteOfThisDeviceToTheItemEndsItsCopyAsItBeginsAndAsItIsAnswered", async () => {
    const b = await following();
    b.f.on("GET", wholeOf(POLL), wholePoll(REV));
    await b.session.whole(POLL);
    const g = gate(b.f, "POST", answerOf(POLL), accepted(H, "answer", POLL));
    const answer = b.session.flow.answer(show(sample(POLL)), "1", null, "screen");
    await settle();
    // While the answer is out the item is no longer what was read: an asker reads for itself.
    await b.session.whole(POLL);
    expect(reads(b)).toBe(2);
    g.open();
    await answer;
    // And what was read while it was out is not kept past its answer.
    await b.session.whole(POLL);
    expect(reads(b)).toBe(3);
    await b.session.whole(POLL);
    expect(reads(b)).toBe(3);
  });

  // The review of the mend, F4: hera's 409 `item_changed` by itself, apart from the write's own beginning and end.
  it("heras409ItemChangedEndsACopyThatLandedAfterTheWriteWasAnswered", async () => {
    const b = await following();
    b.f.on("GET", wholeOf(POLL), wholePoll(REV));
    await b.session.whole(POLL);
    const replyable = sample(POLL, { escapes: { ...sample(POLL).escapes, reply: { enabled: true, via: "router-text", reason: null } } });
    b.f.on("POST", "/v1/items/" + POLL + "/reply", { status: 409, json: refusal("item_changed", "This item changed.") });
    const g = gate(b.f, "GET", wholeOf(POLL), wholePoll(REV));
    const replied = b.session.flow.reply(show(replyable), "Strict, with the audit log on");
    // hera has refused the Reply, and the flow reads the item again (C3.3): the write is over, and with it what the write itself ends.
    await until(() => reads(b) === 2);
    // An asker comes now, and its read is out beside the flow's.
    const asker = b.session.whole(POLL);
    await until(() => reads(b) === 3);
    g.open();
    expect((await asker).item?.id).toBe(POLL);
    expect((await replied).type).toBe("refused");
    await settle();
    // The flow then told that the item changed: whatever the asker's read left is not the item as hera holds it.
    await b.session.whole(POLL);
    expect(reads(b), "the copy read while the refusal was being taken was ended by the telling").toBe(4);
  });

  // The review of the mend, F4: the snapshot the session holds stands against a copy, as against a screen's.
  it("aCopyTheSessionsSnapshotStandsAgainstIsNotKept", async () => {
    const b = await following();
    // hera serves the item whole at a rev below the snapshot the stream brought: the asker has it, to judge as a screen does, and it is kept for no one.
    b.f.on("GET", wholeOf(POLL), wholePoll(REV - 1));
    expect((await b.session.whole(POLL)).item?.rev).toBe(REV - 1);
    await b.session.whole(POLL);
    expect(reads(b), "a copy below the snapshot's rev").toBe(2);
    // The snapshot is marked as superseded, and hera still serves the item at the snapshot's own rev: that copy would hide the mark.
    await b.session.changed(change({ items: [POLL], unread: [POLL] }));
    b.f.on("GET", wholeOf(POLL), wholePoll(REV));
    expect((await b.session.whole(POLL)).item?.rev).toBe(REV);
    await b.session.whole(POLL);
    expect(reads(b), "a copy at the rev of a snapshot marked as superseded").toBe(4);
  });

  it("aPositronItemIsReadForEachAskerOnceItsReadHasLanded", async () => {
    const b = await following();
    b.f.on("GET", wholeOf(POSITRON), { status: 200, json: { item: fetchedPositron("SHARD CONTEXT WORDS") } });
    const first = b.session.whole(POSITRON), second = b.session.whole(POSITRON);
    expect([(await first).item?.withheld, (await second).item?.withheld]).toEqual([false, false]);
    expect(reads(b, POSITRON), "a read on its way is shared").toBe(1);
    await b.session.whole(POSITRON);
    expect(reads(b, POSITRON), "its text is kept by the text cache alone, under its own rules").toBe(2);
  });
});

describe("one session for a pairing: a read refused for its rate is asked once more (the ruling R2 of 2026-11-20)", () => {
  // hera's refusal of a read past the device's 30 a minute, with the wait it asks.
  const limited = (waitS: number): Scripted => ({ status: 429, json: { error: { code: "rate_limited", reason: "Too many requests: wait " + String(waitS) + " s.",
    args: { n: waitS }, retry_after_s: waitS } } });
  const reads = (b: Bench, id: string = POLL): number => sentTo(b.f, "GET", wholeOf(id)).length;
  // The page's clock moved on by `ms`, and the tick of that moment.
  const later = async (b: Bench, ms: number): Promise<void> => {
    await b.clock.advance(ms);
    b.session.tick(b.clock.now());
    await settle();
  };

  it("aSecondRefusalEndsTheReadWithHerasLineForItsAskerAndNoThirdIsAsked", async () => {
    const b = await following();
    b.f.on("GET", wholeOf(POLL), limited(2));
    let read: { item: Item | null; live: boolean } | null = null;
    void b.session.whole(POLL).then((came) => {
      read = came;
    });
    await settle();
    expect([read, reads(b), b.session.line.get()], "the asker waits hera's two seconds, and nothing is said yet").toEqual([null, 1, null]);
    await later(b, 2_000);
    // The second try was refused too: the read ends, hera was heard, and the asker is given hera's own words to say
    // where John is looking at what it asked for; the session says nothing by itself (the review's F1).
    // With it, hera's wait where it is one a read waits out: the screen that shows the item asks once more after it (item/screenModel.ts).
    expect(read).toEqual({ item: null, live: true, refused: "Too many requests: wait 2 s.", waitS: 2 });
    expect([reads(b), b.session.line.get()]).toEqual([2, null]);
    await later(b, 10_000);
    expect(reads(b), "no third read follows by itself").toBe(2);
    // Nothing was kept: the next asker, as the item opened again, asks hera, who has earned it a read by then.
    b.f.on("GET", wholeOf(POLL), { status: 200, json: { item: item("c17-poll") } });
    expect((await b.session.whole(POLL)).item?.id).toBe(POLL);
    expect(reads(b)).toBe(3);
  });

  it("aWaitPastAFewSecondsIsNotWaitedOutAndHerasLineIsGivenAtOnce", async () => {
    const b = await following();
    b.f.on("GET", wholeOf(POLL), limited(30));
    expect(await b.session.whole(POLL)).toEqual({ item: null, live: true, refused: "Too many requests: wait 30 s.", waitS: null });
    expect([reads(b), b.session.line.get()]).toEqual([1, null]);
    await later(b, 30_000);
    expect(reads(b)).toBe(1);
  });

  it("twoAskersOfOneOpeningShareTheReadAndItsOneSecondTry", async () => {
    const b = await following();
    const answers: Scripted[] = [limited(1), { status: 200, json: { item: item("c17-poll") } }];
    b.f.on("GET", wholeOf(POLL), () => answers.shift() ?? { fail: true });
    const first = b.session.whole(POLL), second = b.session.whole(POLL);
    await settle();
    await later(b, 1_000);
    expect([(await first).item?.id, (await second).item?.id]).toEqual([POLL, POLL]);
    expect([reads(b), b.session.line.get()], "one refused read and one after hera's wait, for both").toEqual([2, null]);
  });

  it("theTagOfAPathIsAskedForOnceMoreAndElseSaysWhyItCouldNotBeHad", async () => {
    const b = await following();
    // A chat hera has just opened, of which the session holds no snapshot: its screen opens on the path its tag writes.
    const chat = item("c17-poll", { id: "chat:de0e0003-1794100000", tag: "0a0b0c0d0e0f0a0b" });
    const answers: Scripted[] = [limited(1), { status: 200, json: { item: chat } }];
    b.f.on("GET", wholeOf(chat.id), () => answers.shift() ?? { fail: true });
    let found: { tag: string | null; line: string | null } | null = null;
    void b.session.tagOf(chat.id).then((came) => {
      found = came;
    });
    await settle();
    expect(found).toBeNull();
    await later(b, 1_000);
    expect(found, "the screen opens a second later, and not never").toEqual({ tag: chat.tag, line: null });
    expect(reads(b, chat.id)).toBe(2);
    // hera refuses the second try too: the caller is given hera's line for the screen, and not the line of a device that is offline.
    const other = "chat:de0e0004-1794100000";
    b.f.on("GET", wholeOf(other), limited(2));
    const refused = b.session.tagOf(other);
    await settle();
    await later(b, 2_000);
    expect(await refused).toEqual({ tag: null, line: "Too many requests: wait 2 s." });
    expect(reads(b, other)).toBe(2);
    // hera not answering at all is the line it always was.
    const unheard = "chat:de0e0005-1794100000";
    b.f.on("GET", wholeOf(unheard), { fail: true });
    expect(await b.session.tagOf(unheard)).toEqual({ tag: null, line: "Offline: that item opens when hera answers." });
    expect(reads(b, unheard)).toBe(1);
  });

  it("aLinksTagIsAskedForOnceMoreAfterHerasWait", async () => {
    const b = await bench();
    await live(b);
    const answers: Scripted[] = [limited(1), { status: 200, json: { item: item("c17-steward", { context: null }) } }];
    b.f.on("GET", ITEMS, () => answers.shift() ?? { fail: true });
    let opened: unknown = null;
    void b.session.resolveTag(STEWARD_TAG).then((came) => {
      opened = came;
    });
    await settle();
    expect(opened).toBeNull();
    await later(b, 1_000);
    expect(opened).toEqual({ type: "item", id: STEWARD, tag: STEWARD_TAG });
    expect(sentTo(b.f, "GET", ITEMS)).toHaveLength(2);
  });

  // The review of the mend, F4: the read of a link's tag at both ends of the rule.
  it("aLinksTagRefusedTwiceOrWithALongWaitOpensNothingAndIsNotAskedAThirdTime", async () => {
    const b = await bench();
    await live(b);
    b.f.on("GET", ITEMS, limited(2));
    let opened: unknown = "out";
    void b.session.resolveTag(STEWARD_TAG).then((came) => {
      opened = came;
    });
    await settle();
    expect([opened, sentTo(b.f, "GET", ITEMS).length]).toEqual(["out", 1]);
    await later(b, 2_000);
    // What the link came to carries hera's line (W7's Task 14): hera was reached, and it is no link of a device that is offline.
    expect([opened, sentTo(b.f, "GET", ITEMS).length]).toEqual([{ type: "refused", line: "Too many requests: wait 2 s." }, 2]);
    await later(b, 10_000);
    expect(sentTo(b.f, "GET", ITEMS), "no third read follows by itself").toHaveLength(2);
    // A wait past a few seconds is not waited out.
    b.f.on("GET", ITEMS, limited(30));
    expect(await b.session.resolveTag("ffffffffffffff02")).toEqual({ type: "refused", line: "Too many requests: wait 30 s." });
    await later(b, 30_000);
    expect(sentTo(b.f, "GET", ITEMS)).toHaveLength(3);
  });

  // W7's Task 14 (the plan's Review Focus 3): a link hera refuses for its
  // rate, a second time, is no link of a device that is offline. What it
  // came to is `refused`, with hera's own reason for the screen to say; every
  // other end of a link is what it was.
  it("aLinkHeraRefusesTwiceForItsRateReadsHerasLine", async () => {
    const b = await bench();
    await live(b);
    b.f.on("GET", ITEMS, limited(2));
    let opened: unknown = "out";
    void b.session.resolveTag(STEWARD_TAG).then((came) => {
      opened = came;
    });
    await settle();
    expect([opened, sentTo(b.f, "GET", ITEMS).length], "the first refusal is waited out").toEqual(["out", 1]);
    await later(b, 2_000);
    expect([opened, sentTo(b.f, "GET", ITEMS).length]).toEqual([{ type: "refused", line: "Too many requests: wait 2 s." }, 2]);
    // Nothing of the link was kept, and the session says nothing by itself: the line is the screen's to show, and it is hera's.
    expect([b.session.stored(STEWARD), b.session.line.get()]).toEqual([null, null]);
    expect(linkLine({ type: "refused", line: "Too many requests: wait 2 s." })).toBe("Too many requests: wait 2 s.");
    // hera's 404 still names no item.
    b.f.on("GET", ITEMS, { status: 404, json: refusal("unknown_tag", "No item for that link.") });
    expect(await b.session.resolveTag("ffffffffffffff02")).toEqual({ type: "noItem" });
    // And hera not answering at all is still a link that opens when it does.
    b.f.on("GET", ITEMS, { fail: true });
    expect(await b.session.resolveTag("ffffffffffffff03")).toEqual({ type: "offline" });
    // Each of the two shows the line it always did.
    expect([linkLine({ type: "noItem" }), linkLine({ type: "offline" })]).toEqual(["No item for that link.", "Offline: that item opens when hera answers."]);
  });

  // The review of the mend, F3: no read is sent once the session has closed, the second try of a read that waited among them.
  it("aSessionClosedDuringHerasWaitSendsNoSecondRead", async () => {
    const b = await following();
    b.f.on("GET", wholeOf(POLL), limited(2));
    const linked = "ffffffffffffff01";
    b.f.on("GET", ITEMS, limited(2));
    let read: unknown = "out", tag: unknown = "out", opened: unknown = "out";
    void b.session.whole(POLL).then((came) => {
      read = came;
    });
    void b.session.tagOf("chat:de0e0003-1794100000").then((came) => {
      tag = came;
    });
    b.f.on("GET", wholeOf("chat:de0e0003-1794100000"), limited(2));
    void b.session.resolveTag(linked).then((came) => {
      opened = came;
    });
    await settle();
    const before = b.f.requests.filter((request) => request.method === "GET").length;
    expect([read, tag, opened, before], "three reads refused, each waiting hera's two seconds").toEqual(["out", "out", "out", 3]);
    await b.session.close();
    await settle();
    expect(b.f.requests.filter((request) => request.method === "GET"), "nothing is asked of hera after the close").toHaveLength(before);
    expect([read, tag, opened]).toEqual([{ item: null, live: false }, { tag: null, line: "Offline: that item opens when hera answers." }, { type: "offline" }]);
  });

  // An answer is asked once more by a rule of its own, the flow's (`again`; the lead's ruling of 2026-12-05, on John's Confirm that never reached
  // its session): where hera names a wait of a few seconds, the same answer goes once more after it, under the same id, so that his press becomes
  // the answer; and where that too is refused, it is his to give again, and the strip says that it was not sent. Until that day an answer that
  // hera refused for its rate went once and no more.
  it("anAnswerThatHeraRefusesForItsRateGoesOnceMoreAfterHerWaitByTheFlowsOwnRule", async () => {
    const b = await following();
    b.f.on("POST", answerOf(POLL), { status: 429, json: { error: { code: "rate_limited", reason: "Too many requests: wait 2 s.", args: { n: 2 }, retry_after_s: 2 } } });
    const answering = b.session.flow.answer(show(sample(POLL)), "1", null, "screen");
    await later(b, 1_999);
    expect(sentTo(b.f, "POST", answerOf(POLL)), "hera's two seconds are waited out").toHaveLength(1);
    await later(b, 1);
    expect((await answering).type).toBe("refused");
    await later(b, 5_000);
    const sent = bodiesTo(b.f, answerOf(POLL));
    expect([sent.length, new Set(sent.map((body) => body["answer_id"])).size, sent.map((body) => body["outbox"])], "once more, the same answer, and no third time").toEqual([2, 1, [false, false]]);
    expect(b.session.flow.strip.get()?.text).toBe("Not sent \u00B7 File (2) only \u00B7 ares-pipeline \u00B7 Too many requests: wait 2 s.");
  });
});

// J135 (John, 2026-12-03): a form's review whose one button is Submit answers is no row, and the session submits it.
// What a browser run of that day found, held here: which of his pages makes the submit, what becomes of a review
// whose submit came to nothing, and a Positron form's review, whose options are not in the snapshot the stream keeps.
describe("a form's review with Submit answers alone", () => {
  const REVIEW = { step: 3, steps: 3, review: true, questions: null };
  const SUBMIT = { key: "1", label: "Submit answers", description: null, recommended: false, enabled: true, disabled_reason: null };
  // The routine poll as that review, with the keys of `over` in place of its own.
  const review = (over: Partial<Item> = {}): Item => sample(POLL, { ask: "Submit these answers?", form: REVIEW, options: [SUBMIT], ...over });
  const submits = (b: Bench): Record<string, unknown>[] => bodiesTo(b.f, answerOf(POLL));

  it("aPageThatDidNotAnswerTheLastQuestionWaitsAndSubmitsOnlyAReviewThatIsOpenStill", async () => {
    // Two pages of his, neither of which stepped to the review: each waits its own time, between 2 s and 3.5 s.
    const first = await bench(), second = await bench();
    for (const b of [first, second]) {
      b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
      await live(b);
      await b.session.changed(page([review(), sample(PERMISSION)]));
      await settle();
      // No row for it, and nothing sent at the sight of it.
      expect([displayed(b).includes(POLL), b.session.stream.submits.map((one) => one.id), submits(b)]).toEqual([false, [POLL], []]);
      await b.clock.advance(1_900);
      await settle();
      expect(submits(b)).toEqual([]);
    }
    // The other page of his submitted meanwhile: hera's word takes the review out of the first page's stream, which then sends nothing.
    await first.session.changed(frame(review({ rev: 2, state: "held", stream: null })));
    await first.clock.advance(5_000);
    await settle();
    expect(submits(first)).toEqual([]);
    // The second page's review is open still when its wait ends: it submits, once, as a tap on the button would.
    await second.clock.advance(1_700);
    await settle();
    expect(submits(second).map((body) => [body.choice, body.path])).toEqual([["1", "screen"]]);
    expect(second.session.autoSubmits(POLL)).toBe(true);
    await second.clock.advance(5_000);
    await settle();
    expect(submits(second)).toHaveLength(1);
  });

  it("thePageHeAnsweredTheLastQuestionOnSubmitsAtOnce", async () => {
    const b = await bench();
    await live(b);
    const SECOND = { step: 2, steps: 3, review: false, questions: null };
    const question = sample(POLL, { form: SECOND });
    await b.session.changed(page([question, sample(PERMISSION)]));
    await settle();
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    expect((await b.session.flow.answer(show(question), "1", null, "screen")).type).toBe("held");
    const answerId = String(submits(b)[0]?.answer_id);
    b.f.on("POST", answerOf(POLL), accepted(H2, "answer", POLL));
    await b.clock.advance(3_000);
    // hera chose it in the dialog, and the item is open again at its review.
    await b.session.changed(change({ items: [POLL], snapshots: [review({ rev: 2, display_digest: "2".repeat(64),
      answer: answerOfDevice(answerId, { state: "sent", code: "chosen", text: "\u2713 Chosen 2 of 2", at: "2026-11-07T22:20:08.000Z" }, { path: "screen" }) })],
      holds: [hold(H, "answer", POLL, "applied")] }));
    await settle();
    expect(submits(b).map((body) => body.choice)).toEqual(["1", "1"]);
    expect([displayed(b).includes(POLL), b.session.autoSubmits(POLL)]).toEqual([false, true]);
  });

  // An Undo of the submit, a hold dropped, a refusal: hera serves the review open again with that answer on it, to
  // every page. None submits it again, the page that was put away at the time among them; it is a row with its button.
  it("aReviewWhoseAnswerCameToNothingIsARowOnEveryPageAndIsNotSubmittedAgain", async () => {
    for (const state of ["cancelled", "dropped", "refused", "uncertain"]) {
      const b = await bench();
      b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
      await live(b);
      const undone = review({ rev: 3, answer: answerOfDevice(newUuid(), { state, code: null, text: null, at: "2026-11-07T22:20:08.000Z" }, { device_id: "0f0e0d0c0b0a" }) });
      await b.session.changed(page([undone, sample(PERMISSION)]));
      await settle();
      await b.clock.advance(10_000);
      await settle();
      expect([state, displayed(b).includes(POLL), b.session.stream.submits, submits(b)]).toEqual([state, true, [], []]);
    }
  });

  // A Positron form's review is kept without its options, so the snapshot does not say that it has the one button:
  // until 2026-12-03 it was a row for good, with Submit answers once its text had come. It is submitted once the
  // copy read of it says so, and is a row until then.
  it("aPositronReviewIsSubmittedOnceItsTextHasCome", async () => {
    const b = await bench({ rowsAtOnce: true });
    // The sample is a protected poll; hera classes this review routine, as the session submits no other (stream/submits.ts).
    const routine = { level: "routine", rule: null, context_word: null };
    const kept = sample(POSITRON, { form: REVIEW, risk: routine });
    const read = { ...fetchedPositron(), form: REVIEW, options: [SUBMIT], risk: routine };
    const reading = gate(b.f, "GET", ITEMS, { status: 200, json: { items: [read] } });
    b.f.on("POST", answerOf(POSITRON), accepted(H, "answer", POSITRON));
    await live(b);
    await b.session.changed(page([kept, sample(PERMISSION)]));
    await settle();
    // Its text is asked for, and until it comes it is a row like any, which nothing answers.
    expect([displayed(b).includes(POSITRON), b.session.stream.submits, bodiesTo(b.f, answerOf(POSITRON))]).toEqual([true, [], []]);
    reading.open();
    await settle();
    expect([displayed(b).includes(POSITRON), b.session.stream.submits.map((one) => one.id)]).toEqual([false, [POSITRON]]);
    await b.clock.advance(3_600);
    await settle();
    expect(bodiesTo(b.f, answerOf(POSITRON)).map((body) => [body.choice, body.path])).toEqual([["1", "screen"]]);
  });

  // One that hera classes protected, as the sample is, stays a row once its text has come, with its button, and nothing answers it.
  it("aProtectedPositronReviewStaysARowWithItsButton", async () => {
    const b = await bench({ rowsAtOnce: true });
    b.f.on("GET", ITEMS, { status: 200, json: { items: [{ ...fetchedPositron(), form: REVIEW, options: [SUBMIT] }] } });
    b.f.on("POST", answerOf(POSITRON), accepted(H, "answer", POSITRON));
    await live(b);
    await b.session.changed(page([sample(POSITRON, { form: REVIEW }), sample(PERMISSION)]));
    await settle();
    await b.clock.advance(5_000);
    await settle();
    expect([b.session.rowCopies.get().get(POSITRON)?.options?.map((one) => one.label), displayed(b).includes(POSITRON), b.session.stream.submits,
      bodiesTo(b.f, answerOf(POSITRON))]).toEqual([["Submit answers"], true, [], []]);
  });
});

// CC-210. The filter by kind knows a session's question that lists no option from a poll (stream/filter.ts), by the
// copy that has the item's text. A Positron one is kept without its options, so it is a poll to the filter, as its
// row is tagged, until the read that its row asks for has come; the stream is then arranged anew, and no read is
// made for the filter's sake.
describe("a Positron question that lists no option, under a filter by kind", () => {
  const ASKS = "page:" + "5".repeat(32);
  const only = (kind: string): { kinds: string[]; host: null; group: null; riskyOnly: false } => ({ kinds: [kind], host: null, group: null, riskyOnly: false });

  it("itIsAPollUntilItsTextHasComeAndAnAskFromThenOn", async () => {
    const b = await bench({ rowsAtOnce: true });
    const kept = sample(POSITRON, { id: ASKS });
    const read = { ...fetchedPositron(), id: ASKS, options: [] };
    const reading = gate(b.f, "GET", ITEMS, { status: 200, json: { items: [read] } });
    await live(b);
    await b.session.changed(page([kept, sample(PERMISSION)]));
    await settle();
    // Withheld, it is the poll that its row is tagged: a filter of `poll` shows it, and one of `ask` shows nothing.
    b.session.stream.setFilter(only("ask"));
    expect(displayed(b)).toEqual([]);
    b.session.stream.setFilter(only("poll"));
    expect([displayed(b), b.session.rowCopies.get().has(ASKS), sentTo(b.f, "GET", ITEMS).length]).toEqual([[ASKS], false, 1]);
    // The one read that its row asked for comes: it lists no option, and it leaves the filter of `poll` at once.
    reading.open();
    await settle();
    expect([b.session.rowCopies.get().get(ASKS)?.options, displayed(b)]).toEqual([[], []]);
    expect(b.session.stream.view.get().filterBar).toBe("Filtered: POLL \u00B7 2 hidden (2 blocking) \u00B7 Clear");
    b.session.stream.setFilter(only("ask"));
    expect(displayed(b)).toEqual([ASKS]);
    // Nothing more was asked of hera for it.
    await b.clock.advance(5_000);
    await settle();
    expect(sentTo(b.f, "GET", ITEMS).length).toBe(1);
  });
});

// A press made while the engine is on its way to hera (app/arrival.ts): the
// session tells its record of the arrival each state of the engine, and
// gives the answer flow what a press then waits for. The record's own cases
// are test/core/app/arrival.test.ts, and what the flow makes of a press
// that waited is held in test/core/item/answerFlow.test.ts; here the three
// are one session, as a page has them.
describe("a press made while the engine is on its way to hera", () => {
  // stream-basic's risky yes or no, which is refused while hera is out of reach and never kept.
  const YESNO = "qna:4a5b6c7d8e9f", RISKY_OFFLINE = "Offline: answer it when hera is reachable.";
  // A session whose page is shown and whose engine has set out, with hera's 202 for the answer scripted.
  async function settingOut(): Promise<Bench> {
    const b = await bench();
    b.session.setVisible(true);
    b.f.on("POST", answerOf(YESNO), accepted(H, "answer", YESNO));
    b.session.connectionChanged("syncing", CONNECTION);
    return b;
  }

  it("waitsUntilTheEngineIsLiveAndIsSentThenAsAnyAnswer", async () => {
    const b = await settingOut();
    const answering = b.session.flow.answer(show(sample(YESNO)), "1", null, "screen");
    await settle();
    // The item is `sending` from the press, and nothing is sent: the sync is in, the stream is opening. The strip says that the answer waits
    // for hera, with its Undo (the lead's ruling of 2026-12-05).
    b.session.connectionChanged("connecting", CONNECTION);
    await settle();
    expect([sending(b), queued(b), b.session.flow.strip.get()?.text, b.session.flow.strip.get()?.undoable, bodiesTo(b.f, answerOf(YESNO)), b.session.arriving])
      .toEqual([[YESNO], [], "Waiting for hera \u00B7 Yes \u00B7 ingest-worker-2 \u00B7 Undo", true, [], true]);
    b.session.connectionChanged("live", CONNECTION);
    expect(b.session.arriving).toBe(false);
    expect(await answering).toEqual({ type: "held", holdId: H });
    expect([bodiesTo(b.f, answerOf(YESNO)).map((body) => body["choice"]), b.session.flow.strip.get()?.undoable]).toEqual([["1"], true]);
  });

  it("isTakenAsOneMadeOutOfReachWhereTheEngineFindsHeraSoOrSaysNothingInTime", async () => {
    // The first sync fails: the press is refused then, with the line it always had.
    const lost = await settingOut();
    const refusedThen = lost.session.flow.answer(show(sample(YESNO)), "1", null, "screen");
    await settle();
    expect(lost.session.flow.strip.get()?.text).toBe("Waiting for hera \u00B7 Yes \u00B7 ingest-worker-2 \u00B7 Undo");
    lost.session.connectionChanged("backoff", CONNECTION);
    expect(await refusedThen).toEqual({ type: "refused", line: RISKY_OFFLINE });
    // And each press from then on at once, the engine's next try among them: hera was found out of reach.
    lost.session.connectionChanged("syncing", CONNECTION);
    expect(await lost.session.flow.answer(show(sample(YESNO)), "1", null, "screen")).toEqual({ type: "refused", line: RISKY_OFFLINE });
    expect([sending(lost), bodiesTo(lost.f, answerOf(YESNO))]).toEqual([[], []]);

    // The engine says nothing for the whole bound: the press is taken at its end, and a later one at once.
    const slow = await settingOut();
    const bounded = slow.session.flow.answer(show(sample(YESNO)), "1", null, "screen");
    await slow.clock.advance(ARRIVAL_MS - 1);
    await settle();
    const changes = slow.session.changes.get();
    expect([sending(slow), slow.session.flow.strip.get()?.text, slow.session.arriving]).toEqual([[YESNO], "Waiting for hera \u00B7 Yes \u00B7 ingest-worker-2 \u00B7 Undo", true]);
    await slow.clock.advance(1);
    expect(await bounded).toEqual({ type: "refused", line: RISKY_OFFLINE });
    // No state of the engine changed at the bound's end: the session's own count tells its screens to look again.
    expect([slow.session.arriving, slow.session.changes.get()]).toEqual([false, changes + 1]);
    expect(await slow.session.flow.answer(show(sample(YESNO)), "1", null, "screen")).toEqual({ type: "refused", line: RISKY_OFFLINE });
    expect(bodiesTo(slow.f, answerOf(YESNO))).toEqual([]);
  });

  it("goesOnWhenTheSessionEnds", async () => {
    const b = await settingOut();
    const answering = b.session.flow.answer(show(sample(YESNO)), "1", null, "screen");
    await b.session.close();
    expect(await answering).toEqual({ type: "refused", line: "This device was revoked." });
    expect([b.clock.pending, bodiesTo(b.f, answerOf(YESNO))]).toEqual([0, []]);
  });
});
