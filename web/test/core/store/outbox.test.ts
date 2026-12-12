// The outbox's store (the design, 7.5; S9.5): the routine answers of personal
// items given while hera could not be reached, each the record under its id
// of the store `outbox`, with the digest of the version John was shown, and
// the 600 s, either way of the clock, that decide whether one goes by itself.
//
// A test under a Swift test's name is that test translated, from
// OutboxTests.swift, OutboxContractTests.swift or
// HandoverWireContractTests.swift, with the same inputs and the same expected
// values; the first four are the stream plan's own (two of them under a name
// the Swift has too), the block after the Swift's is the chat plan's own, and
// the last group is this client's. Where the Swift reads `[.blocking: 1]`,
// the counts here are both runs, a 0 for the one with none.
//
// A chat message is entered with the value of its tap (the design, 7.7 point
// 4), and the entering takes a tap and no id: where a Swift test names the
// message shown by its id, the test here takes the tap of a list that drew
// messages of which that one is the newest agent's (`tapOf`), and where the
// Swift names none, the tap of a list that drew no message.
//
// Every character outside ASCII is written as its escape.
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { digestOfItem } from "../../../src/core/digest";
import { ItemCopies } from "../../../src/core/item/copies";
import type { Shown } from "../../../src/core/item/copies";
import { Cache } from "../../../src/core/store/cache";
import { committed, openDb, requested } from "../../../src/core/store/db";
import { DraftStore } from "../../../src/core/store/drafts";
import { OUTBOX_WINDOW_MS, Outbox, OutboxRefused, notSentOf, reviewOf } from "../../../src/core/store/outbox";
import type { OutboxEntry } from "../../../src/core/store/outbox";
import { decodeEvent } from "../../../src/core/wire/events";
import { newUuid } from "../../../src/core/wire/ids";
import { decodeItem, withheldForm } from "../../../src/core/wire/item";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { formatWireTime } from "../../../src/core/wire/time";
import { handover, messagesOf, tapOf } from "../../support/chat";
import { T0 } from "../../support/keys";
import { fixture } from "../../support/node";
import { itemEvent } from "../../support/pages";

// A decoded sample, with the keys of `overrides` in place of its own.
function item(name: string, overrides: Partial<Item> = {}): Item {
  return { ...decodeItem(parseJson(fixture(name))), ...overrides };
}

// The sample stream-basic's items as a sync serves them, in the order of its
// events: each event's sample with the event's seq as its own and no context
// (Fixtures.streamBasicItems).
const FIXTURES: Item[] = (parseJson(fixture("stream-basic")) as { events: { seq: number; item: string }[] }).events.map((entry) => {
  const event = decodeEvent(parseJson(JSON.stringify(itemEvent(entry.seq, entry.item, { context: null }))));
  if (event.payload.type !== "item") throw new Error("the sample " + entry.item + " did not read as an item");
  return event.payload.item;
});

// The Swift tests' items, by their ids: the routine router card in the
// blocking run, ares-pipeline's; the two stewards' questions; clio's menu;
// the stall notice in the rest run; the chat in the rest run,
// ingest-worker-3's; the risky yes or no; the Positron poll, withheld; the
// risky dialog that needs the pane.
const POLL = "qna:2b3b5c56de32", STEWARD = "stq:ingest-steward:ingest-2", NIX = "stq:nix-steward:nix-4", MENU = "qna:c1c2c3c4c5c6";
const NOTICE = "page:0123456789abcdef0123456789abcdef", CHAT = "chat:48d63b54-1793914207";
const YESNO = "qna:4a5b6c7d8e9f", POSITRON = "qna:7d0e4b1c9a2f", DIALOG = "qna:9f3c0d1e2a4b";

// The item `id` of stream-basic, with the keys of `overrides` in place of its own.
function sample(id: string, overrides: Partial<Item> = {}): Item {
  const found = FIXTURES.find((one) => one.id === id);
  if (found === undefined) throw new Error("stream-basic has no item " + id);
  return { ...structuredClone(found), ...overrides };
}

// The version of `it` a screen has shown: the first version a screen's copies keep of it.
const shown = (it: Item): Shown<Item> => new ItemCopies().show(it);

// The device the outbox of these tests is kept for, and another.
const DEVICE = "7c1e2b9a40d3", OTHER = "aaaaaaaaaaaa";

const given = { key: "1", condition: null, path: "screen" as const, answerId: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", givenAt: "2026-11-07T22:20:05.123Z", holdMs: 3000,
  tried: false };

// The Swift tests' `now`, 2026-11-07T22:20:05.000Z, and the moment `millis` before it, in the wire's form.
const NOW = T0;
const ago = (millis: number): string => formatWireTime(NOW - millis);
const ahead = (millis: number): string => formatWireTime(NOW + millis);

// The chat plan's own chat, archive-migrate's in the rest run, and a message
// to it: John's words under their id, given at the tests' `now` with a hold
// of 3 s, on a list that drew the chat's first two messages, both the
// agent's, so that the tap names the second, `m-2002`.
const HANDOVER = item("chat-handover");
const M = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d";
const said = { messageId: M, text: "And the cache size?", givenAt: "2026-11-07T22:20:05.000Z", holdMs: 3000, tap: tapOf(handover.slice(0, 2)), tried: false };

// The tap of a list whose newest agent message is `m-999`: the discussion
// chat as it listed at 21:31:00Z, when that message was its last. The wire's
// form of a time is of one width, so its texts compare as their moments do.
const SHOWN_999 = tapOf(messagesOf("chat:48d63b54-1793914207").filter((one) => one.at <= "2026-11-07T21:31:00.000Z"));

let db: IDBDatabase;
let outbox: Outbox;
let cache: Cache;
let drafts: DraftStore;

beforeEach(async () => {
  db = await openDb(new IDBFactory());
  outbox = new Outbox(db, DEVICE);
  cache = new Cache(db);
  drafts = new DraftStore(db);
});

// Answers `it` with `key` at `at`, under `id`, on the screen, and gives the id
// back: an answer no send of which was tried, unless `tried` says one was.
async function answer(it: Item, p: { key?: string; id?: string; at: string; tried?: boolean }, into: Outbox = outbox): Promise<string> {
  const id = p.id ?? newUuid();
  await into.enqueueAnswer(shown(it), { key: p.key ?? "1", condition: null, path: "screen", answerId: id, givenAt: p.at, holdMs: 3000,
    tried: p.tried ?? false });
  return id;
}

// Why the outbox refuses an answer to `it`, or `kept` when it takes it.
async function refused(it: Item, into: Outbox = outbox): Promise<string> {
  try { await into.enqueueAnswer(shown(it), given); return "kept"; } catch (e) { return (e as OutboxRefused).why; }
}

// Puts `value` under `key` of the store `outbox`, as no call of the outbox does.
async function plant(key: string, value: unknown): Promise<void> {
  const tx = db.transaction("outbox", "readwrite");
  tx.objectStore("outbox").put(value, key);
  await committed(tx);
}

// Sends `text` to the chat `to`, the sample's chat unless one is given, at
// `at` under `id`, on a list that drew no message, and gives the id back.
async function message(text: string, p: { id?: string; at: string; holdMs?: number; to?: Item }, into: Outbox = outbox): Promise<string> {
  const id = p.id ?? newUuid();
  await into.enqueueMessage(p.to ?? sample(CHAT), { messageId: id, text, givenAt: p.at, holdMs: p.holdMs ?? 3000, tap: tapOf([]), tried: false });
  return id;
}

// Why the outbox refuses the message `said` to `chat`, or `kept` when it takes it.
async function refusedMessage(chat: Item, into: Outbox = outbox): Promise<string> {
  try { await into.enqueueMessage(chat, said); return "kept"; } catch (e) { return (e as OutboxRefused).why; }
}

// The handover chat as a Positron chat's snapshot, which the cache keeps withheld.
async function turnPositron(): Promise<void> {
  await cache.applyEvent(1044, { item: item("chat-handover", { positron: true, withheld: true, rev: 2 }) }, await cache.stand());
}

// Every record of the store `outbox` as IndexedDB holds it, as [key, value], in the keys' order.
async function records(over: IDBDatabase = db): Promise<[IDBValidKey, unknown][]> {
  const store = over.transaction("outbox").objectStore("outbox");
  const keys = requested(store.getAllKeys()), values = requested(store.getAll());
  const kept: unknown[] = await values;
  return (await keys).map((key, index) => [key, kept[index]]);
}

// The number by run of the answers under the review at `now`, of one reading of `of`.
const notSentAt = async (now: number, of: Outbox = outbox): Promise<{ blocking: number; rest: number }> => (await of.reading(now)).notSent;

const ids = (entries: OutboxEntry[]): string[] => entries.map((entry) => entry.id);
const targets = (entries: OutboxEntry[]): string[] => entries.map((entry) => entry.target);

// The UTF-16 code units of a text.
const units = (text: string): number[] => Array.from({ length: text.length }, (_, index) => text.charCodeAt(index));

describe("the outbox's store", () => {
  // The plan has the no-document case as a card without its fingerprint. The
  // gateway has a document for such a card (digest.test.ts,
  // aRouterCardWithoutFingerprintHasANullOneInItsRouter), so the case here is
  // an item that is not withheld and has no options (the coordinator's ruling).
  it("theOutboxRefusesARiskyOrProtectedAnswerBeforeItReadsAnything", async () => {
    expect(await refused(item("d3-permission"))).toBe("riskyOrProtected");
    expect(await refused(item("declared-poll"))).toBe("riskyOrProtected");            // protected
    expect(await refused(item("c17-poll", { risk: { level: "extreme", rule: null, context_word: null } }))).toBe("cannotAnswer");   // an unknown level is never read as routine
    expect(await refused(item("c17-positron"))).toBe("positron");
    expect(await refused({ ...item("c17-poll"), positron: true })).toBe("positron");   // a fetched Positron copy too
    expect(await refused(item("c17-poll", { options: null }))).toBe("cannotAnswer");
    expect(await outbox.all()).toEqual([]);
  });

  it("theOutboxKeepsTheDigestOfTheVersionShown", async () => {
    const poll = item("c17-poll"), version = shown(poll);
    poll.ask = "a newer question the store now holds";                                  // the item moves on after it was shown
    await outbox.enqueueAnswer(version, given);
    const [entry] = await outbox.all();
    expect(entry).toEqual({ id: given.answerId, kind: "answer", target: "qna:2b3b5c56de32", key: "1", condition: null, path: "screen",
      digest: "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a", text: null, title: "ares-pipeline", run: "blocking",
      given_at: "2026-11-07T22:20:05.123Z", hold_ms: 3000, shown_message_id: null });
  });

  it("anItemTakesOneWaitingAnswer", async () => {
    await outbox.enqueueAnswer(shown(item("c17-poll")), given);
    await expect(outbox.enqueueAnswer(shown(item("c17-poll")), { ...given, answerId: "8d3e1f2a-5b6c-4d7e-9f80-1a2b3c4d5e6f", key: "2" })).rejects.toMatchObject({ why: "cannotAnswer" });
    expect((await outbox.all()).map((e) => e.key)).toEqual(["1"]);
  });

  it("theWindowIsSixHundredSecondsToTheMillisecond", async () => {
    await outbox.enqueueAnswer(shown(item("c17-poll")), given);                         // given at T0 + 123
    const at = T0 + 123;
    expect([(await outbox.due(at + 599_999)).length, (await outbox.review(at + 599_999)).length]).toEqual([1, 0]);
    expect([(await outbox.due(at + 600_000)).length, (await outbox.review(at + 600_000)).length]).toEqual([0, 1]);
    expect([(await outbox.due(at - 600_000)).length, (await outbox.review(at - 600_000)).length]).toEqual([1, 0]);   // a clock set back
    expect([(await outbox.due(at - 600_001)).length, (await outbox.review(at - 600_001)).length]).toEqual([0, 1]);   // and too far back to tell
    expect(await notSentAt(at + 600_000)).toEqual({ blocking: 1, rest: 0 });
  });
});

describe("OutboxTests.swift", () => {
  it("refusesWhatItMustNotHold", async () => {
    await expect(answer(sample(YESNO), { at: ago(0) })).rejects.toMatchObject({ why: "riskyOrProtected" });
    await expect(answer(sample(POSITRON), { at: ago(0) })).rejects.toMatchObject({ why: "positron" });
    await expect(message("hi", { at: ago(0), to: sample(CHAT, { positron: true }) })).rejects.toMatchObject({ why: "positron" });
    expect(await records()).toEqual([]);
  });

  it("tenMinuteWindow", async () => {
    await answer(sample(POLL), { at: ago(599_000) });
    await answer(sample(STEWARD), { key: "A", at: ago(600_000) });
    await message("hi", { at: ago(601_000) });
    expect(targets(await outbox.due(NOW))).toEqual([POLL]);
    expect(targets(await outbox.review(NOW))).toEqual([STEWARD]);
    expect(await notSentAt(NOW)).toEqual({ blocking: 1, rest: 0 });
    expect((await outbox.expiredMessages(NOW)).map((entry) => entry.text)).toEqual(["hi"]);
    await outbox.empty();
    expect(await outbox.all()).toEqual([]);
  });

  // The window runs 600 s either side of now, so an answer dated far ahead,
  // by a clock set back since the tap, waits for review and does not go by itself.
  it("theWindowRunsBothWaysFromNow", async () => {
    await answer(sample(POLL), { at: ahead(601_000) });
    await answer(sample(STEWARD), { key: "A", at: ahead(599_000) });
    await answer(sample(MENU), { at: ago(599_000) });
    expect(targets(await outbox.review(NOW))).toEqual([POLL]);
    expect(targets(await outbox.due(NOW))).toEqual([MENU, STEWARD]);
  });

  // A second connection over the same factory stands for the store opened again on disk.
  it("outboxSurvivesReopen", async () => {
    const factory = new IDBFactory();
    const first = await openDb(factory);
    await answer(sample(POLL), { id: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", at: ago(60_000) }, new Outbox(first, DEVICE));
    first.close();
    const all = await new Outbox(await openDb(factory), DEVICE).all();
    expect(all.length).toBe(1);
    expect(all[0]?.id).toBe("0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10");
    expect(all[0]?.given_at).toBe(ago(60_000));
    expect(all[0]?.digest).toBe("3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a");
  });
});

describe("OutboxContractTests.swift", () => {
  // The checks run in their order: a value this build does not know, then
  // Positron, then the risk, then what the device holds. Most items below
  // would fail a later check too, so only the order gives the refusal named.
  // Nothing refused is kept.
  //
  // The Swift's last two rows, a router card without its fingerprint and one
  // without its row id, are not refused here: the gateway has a document for
  // each (the digest's S9), so the device can act on it, and they are
  // aRouterCardWithoutItsFingerprintOrItsRowIdIsKept below. In their place
  // stands the item with no document: not withheld, and without options.
  it("theChecksRunInTheirOrder", async () => {
    const poll = (overrides: Partial<Item> = {}): Item => sample(POLL, overrides);
    const risk = (level: string): Item["risk"] => ({ ...poll().risk, level });
    const refusals: [Item, string, string][] = [
      [sample(POSITRON, { kind: "survey" }), "cannotAnswer", "a kind this build does not know, before Positron, the protected level and the withheld text"],
      [poll({ risk: risk("severe") }), "cannotAnswer", "a risk level this build does not know, never read as routine"],
      [sample(POSITRON), "positron", "a Positron item, before its protected level and its withheld text"],
      [poll({ positron: true }), "positron", "a Positron item's fetched copy, whose digest the device can compute"],
      [sample(DIALOG), "riskyOrProtected", "a risky dialog, before its mark that it needs the pane"],
      [poll({ risk: risk("protected") }), "riskyOrProtected", "a protected item"],
      [poll({ risk: risk("risky"), options: null }), "riskyOrProtected", "a risky item, before its digest"],
      [poll({ marks: { ...poll().marks, needs_pane: "Needs the pane for now" } }), "cannotAnswer", "an item that needs the pane"],
      [withheldForm(poll()), "cannotAnswer", "an item withheld that is not Positron's"],
      [poll({ options: null }), "cannotAnswer", "an item with no document: not withheld, and without options"],
    ];
    for (const [it, refusal, comment] of refusals) expect(await refused(it), comment).toBe(refusal);
    expect(await outbox.all()).toEqual([]);
    expect(await records()).toEqual([]);
  });

  // One item takes one waiting answer. A second, under a new id or under the
  // first's, is refused, however old the first is, and the first stays as it
  // was; another item is taken; once the first is removed, the item takes a
  // new answer. A chat takes any number of messages.
  it("anItemTakesOneWaitingAnswer", async () => {
    const first = await answer(sample(POLL), { key: "1", at: ago(700_000) });
    await expect(answer(sample(POLL), { key: "2", at: ago(0) })).rejects.toMatchObject({ why: "cannotAnswer" });
    await expect(answer(sample(POLL), { key: "1", id: first, at: ago(0) })).rejects.toMatchObject({ why: "cannotAnswer" });
    const all = await outbox.all();
    expect(all.length).toBe(1);
    expect([all[0]?.id, all[0]?.key, all[0]?.given_at]).toEqual([first, "1", ago(700_000)]);

    await answer(sample(STEWARD), { key: "A", at: ago(0) });
    await outbox.remove(first);
    const second = await answer(sample(POLL), { key: "2", at: ago(0) });
    expect(ids((await outbox.all()).filter((entry) => entry.target === POLL))).toEqual([second]);

    await message("one", { at: ago(0) });
    await message("two", { at: ago(0) });
    expect((await outbox.all()).filter((entry) => entry.kind === "message").map((entry) => entry.text).sort()).toEqual(["one", "two"]);
  });

  // An id already in the outbox is an error, whichever item or chat the
  // second entry names, and the entry under it keeps what it was given with.
  // The error is the database's own, as the Swift's is. That an answer is
  // refused under a message's id is this client's line.
  it("anIdIsKeptOnce", async () => {
    const answerId = await answer(sample(POLL), { key: "1", at: ago(60_000) });
    await expect(answer(sample(STEWARD), { key: "A", id: answerId, at: ago(0) })).rejects.toMatchObject({ name: "ConstraintError" });
    const messageId = await message("first", { at: ago(60_000) });
    await expect(message("second", { id: messageId, at: ago(0) })).rejects.toMatchObject({ name: "ConstraintError" });
    await expect(message("third", { id: answerId, at: ago(0) })).rejects.toMatchObject({ name: "ConstraintError" });
    await expect(answer(sample(STEWARD), { key: "A", id: messageId, at: ago(0) })).rejects.toMatchObject({ name: "ConstraintError" });

    const entries = await outbox.all();
    expect(ids(entries).sort()).toEqual([answerId, messageId].sort());
    expect(entries.every((entry) => entry.given_at === ago(60_000))).toBe(true);
    expect(entries.find((entry) => entry.id === answerId)?.target).toBe(POLL);
    expect(entries.find((entry) => entry.id === messageId)?.text).toBe("first");
  });

  // An answer keeps its id, John's key, condition and path, the time and the
  // hold as given, the item's id, title and run, and the digest the device
  // computes from the item it shows, not the one the gateway sent with it
  // (C5). A message keeps its text and nothing of an answer's.
  it("anEntryKeepsWhatItWasGiven", async () => {
    const steward = sample(STEWARD, { display_digest: "0".repeat(64) });
    const digest = await digestOfItem(steward);
    expect(digest).not.toBeNull();
    expect(digest).toBe(sample(STEWARD).display_digest);
    await outbox.enqueueAnswer(shown(steward), { key: "A", condition: "only on andoria-08", path: "keyboard",
      answerId: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", givenAt: ago(5_000), holdMs: 6000, tried: false });
    await message("Keep it greppable.", { id: "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", at: ago(4_000), holdMs: 0 });
    expect(await outbox.all()).toEqual([
      { id: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", kind: "answer", target: "stq:ingest-steward:ingest-2", key: "A",
        condition: "only on andoria-08", path: "keyboard", digest, text: null, title: "ingest-steward", run: "blocking",
        given_at: ago(5_000), hold_ms: 6000, shown_message_id: null },
      { id: "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", kind: "message", target: "chat:48d63b54-1793914207", key: null, condition: null,
        path: null, digest: null, text: "Keep it greppable.", title: "ingest-worker-3", run: "rest", given_at: ago(4_000), hold_ms: 0,
        shown_message_id: null },
    ]);
  });

  // An item or a chat that gives no title is named by its id, and an item
  // in no run keeps none. The last two lines are this client's: a chat out of
  // the stream keeps no run either.
  it("anEntryWithoutTitleOrRun", async () => {
    const poll = sample(POLL), chat = sample(CHAT);
    await answer({ ...poll, asker: { ...poll.asker, title: null }, stream: null }, { at: ago(0) });
    await message("hi", { at: ago(0), to: { ...chat, asker: { ...chat.asker, title: null } } });
    const entries = await outbox.all();
    expect(entries.map((entry) => entry.title).sort()).toEqual(["chat:48d63b54-1793914207", "qna:2b3b5c56de32"]);
    expect(entries.filter((entry) => entry.kind === "answer").map((entry) => entry.run)).toEqual([null]);
    const departed = await message("hi", { at: ago(0), to: { ...chat, stream: null } });
    expect((await outbox.all()).filter((entry) => entry.kind === "message").map((entry) => [entry.id === departed, entry.run]).sort()).toEqual(
      [[false, "rest"], [true, null]]);
  });

  // John's text and condition come back code unit for code unit (C0.4): a
  // decomposed and a precomposed e with an acute accent, the Angstrom sign
  // and the A with a ring, a CRLF, a tab, spaces at both ends, a character
  // outside the Basic Multilingual Plane, quotes and a backslash.
  it("textIsKeptByteForByte", async () => {
    const text = " Cafe\u0301 caf\u00E9\r\n\tline two \u{1D11E} \"quoted\" \\ end  ";
    const condition = "only if \u212B or \u00C5 ";
    await outbox.enqueueAnswer(shown(sample(STEWARD)), { key: "A", condition, path: "screen", answerId: newUuid(), givenAt: ago(0), holdMs: 3000, tried: false });
    await message(text, { at: ago(0) });
    const entries = await outbox.all();
    expect(entries.flatMap((entry) => (entry.text === null ? [] : [units(entry.text)]))).toEqual([units(text)]);
    expect(entries.flatMap((entry) => (entry.condition === null ? [] : [units(entry.condition)]))).toEqual([units(condition)]);
  });

  // An entry goes by itself while it is younger than 600 s, to the
  // millisecond, and while it is dated no more than 600 s after `now`, by a
  // clock set back since. At 600 s old, or more than 600 s ahead, an answer
  // waits for review and a message goes back to its composer, and neither
  // read lists the other kind. Reading removes nothing.
  it("theWindowIsSixHundredSecondsToTheMillisecond", async () => {
    const young = await answer(sample(POLL), { at: ago(599_999) });
    const old = await answer(sample(STEWARD), { key: "A", at: ago(600_000) });
    const near = await answer(sample(MENU), { at: ahead(600_000) });
    const far = await answer(sample(NOTICE), { at: ahead(600_001) });
    const youngMessage = await message("young", { at: ago(599_999) });
    const oldMessage = await message("old", { at: ago(600_000) });
    const farMessage = await message("far", { at: ahead(600_001) });

    expect(new Set(ids(await outbox.due(NOW)))).toEqual(new Set([young, near, youngMessage]));
    expect(ids(await outbox.review(NOW))).toEqual([old, far]);
    expect(ids(await outbox.expiredMessages(NOW))).toEqual([oldMessage, farMessage]);

    const aMillisecondLater = NOW + 1;
    expect(new Set(ids(await outbox.due(aMillisecondLater)))).toEqual(new Set([near, far, farMessage]));
    expect(new Set(ids(await outbox.review(aMillisecondLater)))).toEqual(new Set([young, old]));
    expect(new Set(ids(await outbox.expiredMessages(aMillisecondLater)))).toEqual(new Set([youngMessage, oldMessage]));
    expect(await notSentAt(NOW)).toEqual({ blocking: 1, rest: 1 });
    expect((await outbox.all()).length).toBe(7);
  });

  // Every read lists its entries oldest given first, then by id, whatever
  // order they were given in. In each read below the ids run against the
  // times, and two entries share a time.
  it("entriesComeOldestFirstThenById", async () => {
    const uuid = (prefix: string): string => prefix + "000000-0000-4000-8000-000000000000";
    // For review: an answer 700 s old, and two 900 s old.
    await answer(sample(POLL), { id: uuid("a3"), at: ago(700_000) });
    await answer(sample(STEWARD), { key: "A", id: uuid("c3"), at: ago(900_000) });
    await answer(sample(MENU), { id: uuid("b3"), at: ago(900_000) });
    // Back to the composer: two messages 700 s old, and one 900 s old.
    await message("hi", { id: uuid("b2"), at: ago(700_000) });
    await message("hi", { id: uuid("c2"), at: ago(900_000) });
    await message("hi", { id: uuid("a2"), at: ago(700_000) });
    // Due: a message 5 s old, and a message and an answer 1 s old.
    await message("hi", { id: uuid("e1"), at: ago(5_000) });
    await message("hi", { id: uuid("d1"), at: ago(1_000) });
    await answer(sample(NIX), { key: "A", id: uuid("f1"), at: ago(1_000) });

    expect(ids(await outbox.review(NOW))).toEqual(["b3", "c3", "a3"].map(uuid));
    expect(ids(await outbox.expiredMessages(NOW))).toEqual(["c2", "a2", "b2"].map(uuid));
    expect(ids(await outbox.due(NOW))).toEqual(["e1", "d1", "f1"].map(uuid));
    expect(ids(await outbox.all())).toEqual(["b3", "c2", "c3", "a2", "a3", "b2", "e1", "d1", "f1"].map(uuid));
  });

  // The counts are `review`'s answers by run: the blocking and the rest
  // apart, nothing younger than 600 s, no message, and an answer to an item
  // that was in no run under the rest, so that their sum is always `review`'s
  // count.
  it("notSentCountsAreTheReviewByRun", async () => {
    const old = ago(900_000);
    await answer(sample(POLL), { at: old });
    await answer(sample(STEWARD), { key: "A", at: old });
    await answer(sample(POLL, { id: "qna:aaaaaaaaaaaa", stream: "rest" }), { at: old });
    await answer(sample(POLL, { id: "qna:bbbbbbbbbbbb", stream: null }), { at: old });
    await answer(sample(MENU), { at: ago(30_000) });
    await message("hi", { at: old });

    const counts = await notSentAt(NOW);
    expect(counts).toEqual({ blocking: 2, rest: 2 });
    expect(counts.blocking + counts.rest).toBe((await outbox.review(NOW)).length);
    expect(await notSentAt(NOW - 600_000)).toEqual({ blocking: 0, rest: 0 });
    // 1,000 s before `now`, the answer given 970 s after that is dated beyond
    // the window and counts; those given 100 s after it are due.
    expect(await notSentAt(NOW - 1_000_000)).toEqual({ blocking: 1, rest: 0 });
  });

  // `remove` takes only the entry it names, of either kind, and an id not
  // kept changes nothing. `empty` takes every entry, young and old, and the
  // outbox takes new ones after.
  it("removeTakesOneAndEmptyTakesAll", async () => {
    const answerId = await answer(sample(POLL), { at: ago(0) });
    const oldAnswer = await answer(sample(STEWARD), { key: "A", at: ago(900_000) });
    const messageId = await message("hi", { at: ago(0) });

    await outbox.remove(newUuid());
    expect((await outbox.all()).length).toBe(3);
    await outbox.remove(messageId);
    expect(new Set(ids(await outbox.all()))).toEqual(new Set([answerId, oldAnswer]));
    await outbox.remove(answerId);
    expect(ids(await outbox.all())).toEqual([oldAnswer]);

    await message("hi", { at: ago(0) });
    await outbox.empty();
    expect([await outbox.all(), await outbox.due(NOW), await outbox.review(NOW)]).toEqual([[], [], []]);
    expect(await notSentAt(NOW)).toEqual({ blocking: 0, rest: 0 });
    expect(await records()).toEqual([]);
    await answer(sample(POLL), { at: ago(0) });
    expect((await outbox.all()).length).toBe(1);
  });

  // Every field of both kinds comes back over a second connection, and the
  // reads list there what they listed before. Where the Swift reads the
  // rows' columns out of SQLite, the records are read here as IndexedDB holds
  // them: each entry whole, under its id, with the device it was given under
  // and nothing else beside.
  it("everyFieldSurvivesReopening", async () => {
    const factory = new IDBFactory();
    db = await openDb(factory);
    const first = new Outbox(db, DEVICE);
    await first.enqueueAnswer(shown(sample(STEWARD)), { key: "B", condition: "only on andoria-08", path: "keyboard",
      answerId: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", givenAt: ago(700_000), holdMs: 6000, tried: false });
    await message("Keep it greppable.", { id: "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", at: ago(60_000), holdMs: 0 }, first);
    const written = await first.all();
    db.close();

    const again = await openDb(factory);
    const reopened = new Outbox(again, DEVICE);
    expect(written.length).toBe(2);
    expect(await reopened.all()).toEqual(written);
    expect(ids(await reopened.review(NOW))).toEqual(["0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"]);
    expect(ids(await reopened.due(NOW))).toEqual(["4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"]);
    expect(await records(again)).toEqual([
      ["0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", { ...written[0], device_id: DEVICE }],
      ["4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", { ...written[1], device_id: DEVICE }],
    ]);
    expect(written[0]).toEqual({ id: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", kind: "answer", target: STEWARD, key: "B",
      condition: "only on andoria-08", path: "keyboard", digest: sample(STEWARD).display_digest, text: null, title: "ingest-steward",
      run: "blocking", given_at: ago(700_000), hold_ms: 6000, shown_message_id: null });
  });

  // A Positron chat takes no message, as its fetched copy or as it arrives
  // withheld, and nothing of either is kept (C1.6). Nor does a chat the
  // cache's own record holds as Positron, whatever the chat handed in says,
  // as the snapshot of a model that has not heard of the chat's turn: the
  // record is read in the write's own transaction. The chat plan's case, with
  // the Swift's withheld form after its first line; the cache's record where
  // the Swift has the store's row.
  it("aPositronChatTakesNoMessage", async () => {
    expect(await refusedMessage({ ...HANDOVER, positron: true })).toBe("positron");
    expect(await refusedMessage(withheldForm({ ...HANDOVER, positron: true }))).toBe("positron");
    await turnPositron();                                                           // the store holds it as Positron now
    expect(await refusedMessage(HANDOVER)).toBe("positron");                        // whatever the model's own snapshot still says
    expect(await outbox.all()).toEqual([]);
    expect(await records()).toEqual([]);
  });

  // M35: a message that goes back to its chat with no model of the chat open
  // leaves the outbox and joins the chat's stored draft, before what the
  // draft keeps, in one write; one that has left already moves nothing, and
  // the draft stays. The chat plan's case, then the Swift's last lines: a
  // chat with no draft keeps the text alone.
  it("aMessageMovesToItsDraftInOneWrite", async () => {
    await drafts.set(HANDOVER.id, "typed since", { positron: false });
    await outbox.enqueueMessage(HANDOVER, said);
    const opened = vi.spyOn(db, "transaction");
    expect(await outbox.moveMessageToDraft(M)).toBe("moved");
    expect(opened.mock.calls).toEqual([[["outbox", "drafts", "cache"], "readwrite"]]);
    opened.mockRestore();
    expect([await outbox.all(), await drafts.get(HANDOVER.id)]).toEqual([[], "And the cache size?\ntyped since"]);
    expect(await outbox.moveMessageToDraft(M)).toBe("gone");
    expect(await drafts.get(HANDOVER.id)).toBe("And the cache size?\ntyped since");

    const second = await message("Second.", { at: ago(700_000), to: HANDOVER });
    await drafts.set(HANDOVER.id, null, { positron: false });
    expect([await outbox.moveMessageToDraft(second), await drafts.get(HANDOVER.id), await records()]).toEqual(["moved", "Second.", []]);
  });
});

describe("HandoverWireContractTests.swift", () => {
  const DISCUSSION = sample(CHAT);
  const OLD = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", SMALL = "7d3e9c1a-5b2f-4e8d-9a6c-1f2e3d4c5b6a";

  // A second connection over the same factory stands for the store opened
  // again on disk. Where the Swift reads the rows' JSON, the records are read
  // here as IndexedDB holds them; and where the Swift's row that names none
  // leaves the key out, the record here holds it as null: an entry is never
  // kept without the key (the design, 7.7 point 5).
  it("theOutboxKeepsTheMessageNamedAcrossAReopening", async () => {
    const factory = new IDBFactory();
    const first = await openDb(factory), o = new Outbox(first, DEVICE);
    await o.enqueueMessage(DISCUSSION, { messageId: M, text: "Keep it greppable.", givenAt: ago(0), holdMs: 3000, tap: SHOWN_999, tried: false });
    // This one names none.
    await o.enqueueMessage(DISCUSSION, { messageId: SMALL, text: "And small.", givenAt: ahead(1), holdMs: 3000, tap: tapOf([]), tried: false });
    first.close();

    const again = await openDb(factory), reopened = new Outbox(again, DEVICE);
    expect((await reopened.all()).map((entry) => entry.shown_message_id)).toEqual(["m-999", null]);
    expect((await reopened.due(NOW)).length).toBe(2);
    const rows = (await records(again)).map(([, value]) => value as Record<string, unknown>).sort((a, b) => (String(a["given_at"]) < String(b["given_at"]) ? -1 : 1));
    expect(rows.length).toBe(2);
    expect(rows[0]?.["shown_message_id"]).toBe("m-999");
    expect([Object.hasOwn(rows[1] ?? {}, "shown_message_id"), rows[1]?.["shown_message_id"]]).toEqual([true, null]);
  });

  // Review Focus 5 of the handover's plan. The row is the Swift's, key for
  // key, with the device it was given under beside it, without which no
  // record is this outbox's.
  it("anEntryKeptByABuildThatNamedNoneReadsAsNamingNone", async () => {
    await plant(OLD, { id: OLD, kind: "message", target: "chat:48d63b54-1793914207", text: "Keep it greppable.", title: "ingest-worker-3",
      run: "rest", given_at: "2026-11-07T22:20:05.000Z", hold_ms: 3000, device_id: DEVICE });
    await outbox.enqueueMessage(DISCUSSION, { messageId: M, text: "And small.", givenAt: ahead(1), holdMs: 3000, tap: SHOWN_999, tried: false });
    // One old row breaks no read.
    const all = await outbox.all();
    expect(ids(all)).toEqual([OLD, M]);
    const old = all[0];
    expect([old?.shown_message_id, old?.text, old?.hold_ms, old?.given_at]).toEqual([null, "Keep it greppable.", 3000, ago(0)]);
    expect([old?.title, old?.run]).toEqual(["ingest-worker-3", "rest"]);
    expect(all[1]?.shown_message_id).toBe("m-999");
    expect(ids(await outbox.due(NOW))).toEqual([OLD, M]);
  });
});

describe("a chat's waiting message (the chat plan's own cases)", () => {
  // The value named is the tap's and no other: the entering has no parameter
  // for an id (test/types/tap.typetest.ts holds what does not compile).
  it("aMessagesEntryKeepsWhatItsChatShowedAtTheTap", async () => {
    await outbox.enqueueMessage(HANDOVER, said);
    expect(await outbox.all()).toEqual([{ id: M, kind: "message", target: "chat:e6f7a8b9-1794060000", key: null, condition: null, path: null, digest: null,
      text: "And the cache size?", title: "archive-migrate", run: "rest", given_at: "2026-11-07T22:20:05.000Z", hold_ms: 3000, shown_message_id: "m-2002" }]);
    await outbox.enqueueMessage(HANDOVER, { ...said, messageId: "7d3e9c1a-5b2f-4e8d-9a6c-1f2e3d4c5b6a", tap: tapOf([]) });
    expect((await outbox.all()).map((e) => e.shown_message_id)).toEqual(["m-2002", null]);        // a chat that listed no agent message: null, the key present
    // The records as the store holds them: each entry whole under its id, with the device it was given under and nothing beside.
    expect(await records()).toEqual((await outbox.all()).map((entry) => [entry.id, { ...entry, device_id: DEVICE }]));
  });

  // The chat plan's `anEntryKeptWithoutTheKeyReadsAsNamingNoneAndIsSentWithNull`,
  // under the name the pre-flight gave its half here (D26): what is sent is
  // the flow's to hold. Every read that hands an entry out hands the key with it.
  it("anEntryKeptWithoutTheKeyReadsAsNamingNone", async () => {
    await outbox.enqueueMessage(HANDOVER, said);
    const { shown_message_id: _dropped, ...older } = (await outbox.all())[0]!;
    expect(_dropped).toBe("m-2002");
    await requested(db.transaction("outbox", "readwrite").objectStore("outbox").put({ ...older, device_id: DEVICE }, M));    // the record as a build that named none would have kept it
    expect(Object.hasOwn((await records())[0]?.[1] as object, "shown_message_id")).toBe(false);
    const [read] = await outbox.all();
    expect("shown_message_id" in read!).toBe(true);
    expect(read!.shown_message_id).toBeNull();
    const reads = [await outbox.all(), await outbox.due(NOW), await outbox.expiredMessages(NOW + OUTBOX_WINDOW_MS), [await outbox.takeMessage(M)]];
    for (const handed of reads) expect(handed).toEqual([{ ...older, shown_message_id: null }]);
  });

  // D3 (4): the message `id` leaves the outbox for an open composer in the
  // one transaction that reads it, whether or not a send of it was tried,
  // since its text goes back with its id. An answer, another device's record,
  // a record that is no entry and an id not kept are none: null, and nothing
  // is deleted.
  it("takeMessageReadsAndDeletesInOneTransactionAndOnlyAMessageOfThisDevice", async () => {
    await outbox.enqueueMessage(HANDOVER, said);
    const tried = await message("tried once", { at: ago(1000), to: HANDOVER });
    expect(await outbox.markTried(tried)).toBe(true);
    const answered = await answer(sample(POLL), { at: ago(0) });
    const theirs = await message("theirs", { at: ago(0), to: HANDOVER }, new Outbox(db, OTHER));
    await plant("stray", { kind: "message", device_id: DEVICE });
    const before = await records();

    const opened = vi.spyOn(db, "transaction");
    expect([await outbox.takeMessage(answered), await outbox.takeMessage(theirs), await outbox.takeMessage("stray"), await outbox.takeMessage(newUuid())]).toEqual([null, null, null, null]);
    expect(await records()).toEqual(before);
    opened.mockClear();
    expect(await outbox.takeMessage(M)).toEqual({ id: M, kind: "message", target: HANDOVER.id, key: null, condition: null, path: null, digest: null,
      text: "And the cache size?", title: "archive-migrate", run: "rest", given_at: "2026-11-07T22:20:05.000Z", hold_ms: 3000, shown_message_id: "m-2002" });
    expect(opened.mock.calls).toEqual([["outbox", "readwrite"]]);
    opened.mockRestore();
    expect(await outbox.takeMessage(M)).toBeNull();
    expect((await outbox.takeMessage(tried))?.text).toBe("tried once");
    expect((await records()).map(([key]) => key).sort()).toEqual([answered, theirs, "stray"].sort());
  });

  // D3 (3): a message a send of which was tried may be with hera, so it never
  // moves to a stored draft, from where a later Send would go under a new id;
  // it waits in the outbox, as it was, for its chat's composer.
  it("aMessageWhoseSendWasTriedDoesNotMoveToItsDraft", async () => {
    await drafts.set(HANDOVER.id, "typed since", { positron: false });
    await outbox.enqueueMessage(HANDOVER, { ...said, givenAt: ago(700_000) });
    expect(await outbox.markTried(M)).toBe(true);
    const before = await records();
    expect(await outbox.moveMessageToDraft(M)).toBe("tried");
    expect([await records(), await drafts.get(HANDOVER.id)]).toEqual([before, "typed since"]);
    expect(ids(await outbox.expiredMessages(NOW))).toEqual([M]);
  });

  // The fix wave's W1: a message that was POSTed before it was entered, or
  // that goes under an id that went out before, is entered with the mark, in
  // the one write that enters it: the record is the one `markTried` would
  // leave, the entry reads as any other, and it never moves to a stored
  // draft.
  it("aMessageEnteredAsTriedAnswersTriedAndStays", async () => {
    await drafts.set(HANDOVER.id, "typed since", { positron: false });
    const opened = vi.spyOn(db, "transaction");
    await outbox.enqueueMessage(HANDOVER, { ...said, givenAt: ago(700_000), tried: true });
    expect(opened.mock.calls).toEqual([[["outbox", "cache"], "readwrite"]]);
    opened.mockRestore();
    const before = await records();
    expect(before).toEqual([[M, { id: M, kind: "message", target: HANDOVER.id, key: null, condition: null, path: null, digest: null,
      text: "And the cache size?", title: "archive-migrate", run: "rest", given_at: ago(700_000), hold_ms: 3000, shown_message_id: "m-2002",
      device_id: DEVICE, tried: true }]]);
    expect("tried" in (await outbox.all())[0]!).toBe(false);
    expect(await outbox.moveMessageToDraft(M)).toBe("tried");
    expect([await records(), await drafts.get(HANDOVER.id)]).toEqual([before, "typed since"]);
    expect(ids(await outbox.expiredMessages(NOW))).toEqual([M]);
  });

  // And one entered as never tried carries no such key at all, as before, and moves.
  it("aMessageEnteredUntriedCarriesNoMark", async () => {
    await outbox.enqueueMessage(HANDOVER, { ...said, givenAt: ago(700_000), tried: false });
    expect(Object.hasOwn((await records())[0]?.[1] as object, "tried")).toBe(false);
    expect(await outbox.moveMessageToDraft(M)).toBe("moved");
    expect([await records(), await drafts.get(HANDOVER.id)]).toEqual([[], "And the cache size?"]);
  });

  // D20: the message of a chat the cache's record holds as Positron goes to
  // no stored draft (C1.6), tried or not, and nothing is changed: the move
  // reads the record in its own transaction, as the entering does, so that
  // it and the cache's sweep of a chat that turns are ordered by the one
  // database. The sweep takes such a message with the snapshot's write; the
  // record is planted here as a write that swept nothing would leave it.
  it("aMessageOfAChatTheCacheHoldsAsPositronMovesToNoDraft", async () => {
    await turnPositron();
    const entry: OutboxEntry = { id: M, kind: "message", target: HANDOVER.id, key: null, condition: null, path: null, digest: null,
      text: "And the cache size?", title: HANDOVER.id, run: "rest", given_at: ago(700_000), hold_ms: 3000, shown_message_id: "m-2002" };
    for (const record of [{ ...entry, device_id: DEVICE }, { ...entry, device_id: DEVICE, tried: true }]) {
      await plant(M, record);
      expect(await outbox.moveMessageToDraft(M)).toBe("positron");
      expect([await records(), await requested(db.transaction("drafts").objectStore("drafts").getAllKeys())]).toEqual([[[M, record]], []]);
    }
  });

  // Only a message of this device's moves: an answer, another device's
  // message, a record that is no entry and an id not kept read `gone`, and
  // neither store is changed.
  it("onlyAMessageOfThisDeviceMovesToItsDraft", async () => {
    const answered = await answer(sample(POLL), { at: ago(0) });
    const theirs = await message("theirs", { at: ago(0), to: HANDOVER }, new Outbox(db, OTHER));
    await plant("stray", { kind: "message", target: HANDOVER.id, text: "no entry", device_id: DEVICE });
    const before = await records();
    for (const id of [answered, theirs, "stray", newUuid()]) expect(await outbox.moveMessageToDraft(id), id).toBe("gone");
    expect([await records(), await requested(db.transaction("drafts").objectStore("drafts").getAllKeys())]).toEqual([before, []]);
  });

  // The entering is one transaction over the outbox and the cache, whose
  // record of the chat it reads; a Positron chat is refused before one opens.
  it("aMessageIsEnteredInOneTransactionOverTheOutboxAndTheCache", async () => {
    const opened = vi.spyOn(db, "transaction");
    await outbox.enqueueMessage(HANDOVER, said);
    expect(opened.mock.calls).toEqual([[["outbox", "cache"], "readwrite"]]);
    opened.mockClear();
    expect(await refusedMessage({ ...HANDOVER, positron: true })).toBe("positron");
    expect(opened.mock.calls).toEqual([]);
    opened.mockRestore();
    // A personal snapshot in the cache stands in no message's way.
    await cache.applyEvent(1044, { item: item("chat-handover", { rev: 2 }) }, await cache.stand());
    expect((await cache.item(HANDOVER.id))?.rev).toBe(2);
    await message("And again?", { at: ahead(1), to: HANDOVER });
    expect((await outbox.all()).map((entry) => entry.text)).toEqual(["And the cache size?", "And again?"]);
  });
});

describe("the outbox, beside what the Swift holds", () => {
  it("the window is 600 s, in milliseconds", () => {
    expect(OUTBOX_WINDOW_MS).toBe(600_000);
  });

  it("a refusal says why, by name and in its message", async () => {
    const caught: unknown = await outbox.enqueueAnswer(shown(sample(YESNO)), given).catch((error: unknown) => error);
    expect(caught).toBeInstanceOf(OutboxRefused);
    expect(caught).toBeInstanceOf(Error);
    expect(caught).toMatchObject({ name: "OutboxRefused", why: "riskyOrProtected" });
  });

  // The four checks are made before anything is asked of the database: over
  // a connection that is closed, where any transaction throws, each refusal
  // is still the outbox's own, and only an answer it would take meets the
  // database's error.
  it("aRefusalAsksNothingOfTheDatabase", async () => {
    db.close();
    expect(await refused(sample(POSITRON, { kind: "survey" }))).toBe("cannotAnswer");
    expect(await refused(sample(POSITRON))).toBe("positron");
    expect(await refused(sample(DIALOG))).toBe("riskyOrProtected");
    expect(await refused(sample(POLL, { options: null }))).toBe("cannotAnswer");
    await expect(outbox.enqueueAnswer(shown(sample(POLL)), given)).rejects.toMatchObject({ name: "InvalidStateError" });
    // A Positron chat's message likewise, and a personal chat's meets the database's error.
    expect(await refusedMessage({ ...HANDOVER, positron: true })).toBe("positron");
    await expect(outbox.enqueueMessage(HANDOVER, said)).rejects.toMatchObject({ name: "InvalidStateError" });
  });

  // Where the Swift refuses a router card without its fingerprint, and one
  // without its row id, the gateway has a document for each and is the judge
  // of the answer (the digest's S9): the device can act on it, so the outbox
  // keeps the answer, under the digest of that document.
  it("aRouterCardWithoutItsFingerprintOrItsRowIdIsKept", async () => {
    const bare = sample(POLL, { fingerprint: null });
    const rowless = sample(MENU, { native: { ...sample(MENU).native, router_id: null } });
    const first = await answer(bare, { at: ago(0) }), second = await answer(rowless, { at: ago(0) });
    const all = await outbox.all();
    expect(all.length).toBe(2);
    expect(all.find((entry) => entry.id === first)?.digest).toBe(await digestOfItem(bare));
    expect(all.find((entry) => entry.id === second)?.digest).toBe(await digestOfItem(rowless));
    expect(await digestOfItem(bare)).not.toBe(await digestOfItem(sample(POLL)));
    expect(await digestOfItem(rowless)).not.toBe(await digestOfItem(sample(MENU)));
  });

  // The store is shared with every write of the pairing, so `take` says
  // whether this call was the one that removed the entry.
  it("takeRemovesTheEntryAndSaysWhetherItWasThere", async () => {
    const kept = await answer(sample(POLL), { at: ago(0) });
    const other = await answer(sample(STEWARD), { key: "A", at: ago(0) });
    expect(await outbox.take(newUuid())).toBe(false);
    expect(await outbox.take(kept)).toBe(true);
    expect(await outbox.take(kept)).toBe(false);
    expect(ids(await outbox.all())).toEqual([other]);
  });

  // An entry carries a mark that a send of it was tried (`markTried`), which
  // whoever sends it writes before its POST: only an entry that is there is
  // marked, and the mark is the record's alone, so the entry reads as it did
  // and is still due. `take` then removes a marked entry as any other, and
  // says false of it: its answer may have reached hera, so it is not unsent
  // for certain, as one whose entry has gone is not.
  it("aSendTriedIsMarkedInTheStoreAndTakeSaysFalseOfIt", async () => {
    const tried = await answer(sample(POLL), { at: ago(2000) });
    const untried = await answer(sample(STEWARD), { key: "A", at: ago(1000) });
    const before = await outbox.all();
    expect(await outbox.markTried(tried)).toBe(true);
    expect(await outbox.markTried(tried), "a second send of it marks it again").toBe(true);
    expect(await outbox.markTried(newUuid()), "an entry that has gone is not marked, and nothing is put").toBe(false);
    expect([await outbox.all(), ids(await outbox.due(NOW)), (await records()).length]).toEqual([before, [tried, untried], 2]);
    expect(new Map((await records()).map(([key, value]) => [key, (value as { tried?: unknown }).tried]))).toEqual(new Map([[tried, true], [untried, undefined]]));
    // The mark outlives the rewriting of a record's title.
    await outbox.withholdTitle(POLL);
    expect(await outbox.take(tried)).toBe(false);
    expect(await outbox.take(untried)).toBe(true);
    expect(await records()).toEqual([]);
  });

  // The mark is this device's to write on its own entries: another device's
  // record, and one that is no record of the outbox's, is not marked, so that
  // no send follows; and once the pairing has ended nothing is written.
  it("onlyAnEntryOfThisDeviceIsMarked", async () => {
    const theirs = await answer(sample(POLL), { at: ago(0) }, new Outbox(db, OTHER));
    await plant("stray", "a text");
    const before = await records();
    expect([await outbox.markTried(theirs), await outbox.markTried("stray")]).toEqual([false, false]);
    expect(await records()).toEqual(before);
    const mine = await answer(sample(POLL), { at: ago(0) });
    outbox.end();
    await expect(outbox.markTried(mine)).rejects.toThrow("ended");
  });

  // An answer whose call got no answer before it was put here may be with
  // hera, which answers a second POST of its id with the first's result
  // (C3.1): it is entered with the mark, in the one write that enters it, as
  // a message that was POSTed is (`enqueueMessage`), so that `take` never
  // says of it that it is unsent for certain. One given while hera could not
  // be reached carries no such key. The entry reads the same either way.
  it("anAnswerEnteredAsTriedCarriesTheMarkAndTakeSaysFalseOfIt", async () => {
    const lost = await answer(sample(POLL), { at: ago(2000), tried: true });
    const offline = await answer(sample(STEWARD), { key: "A", at: ago(1000) });
    const markOf = (value: unknown): unknown => (Object.hasOwn(value as object, "tried") ? (value as { tried: unknown }).tried : "no key");
    expect(new Map((await records()).map(([key, value]) => [key, markOf(value)]))).toEqual(new Map<IDBValidKey, unknown>([[lost, true], [offline, "no key"]]));
    expect((await outbox.all()).map((entry) => [entry.id, "tried" in entry])).toEqual([[lost, false], [offline, false]]);
    expect(ids(await outbox.due(NOW))).toEqual([lost, offline]);
    expect([await outbox.take(lost), await outbox.take(offline)]).toEqual([false, true]);
  });

  // The mark of a send that was never signed is taken off again (`untried`):
  // the record is then as it was entered, and `take` says of it that it is
  // unsent for certain. Only a mark that stands on that one send is taken
  // off. One that an earlier send left, whose POST may have reached hera,
  // one the entry was entered with, and one this build cannot tell the
  // origin of, each stay, whatever send of the entry is taken back after.
  it("onlyTheMarkOfTheOneSendThatWroteItIsTakenOff", async () => {
    const recordOf = async (id: string): Promise<unknown> => (await records()).find(([key]) => key === id)?.[1];
    const once = await answer(sample(POLL), { at: ago(4000) });
    const entered = await recordOf(once);
    expect(await outbox.markTried(once)).toBe(true);
    await outbox.untried(once);
    expect(await recordOf(once)).toEqual(entered);
    // A second refusal of the store's, at the next flush, comes to the same.
    expect(await outbox.markTried(once)).toBe(true);
    await outbox.untried(once);
    expect(await recordOf(once)).toEqual(entered);

    // An earlier send's mark: that send's POST was made, and nothing takes its mark off.
    const twice = await answer(sample(STEWARD), { key: "A", at: ago(3000) });
    expect([await outbox.markTried(twice), await outbox.markTried(twice)]).toEqual([true, true]);
    await outbox.untried(twice);
    // An answer entered with the mark, its call lost before it was put here.
    const lost = await answer(sample(MENU), { at: ago(2000), tried: true });
    expect(await outbox.markTried(lost)).toBe(true);
    await outbox.untried(lost);
    // A message entered with the mark: no stored draft takes it, as before.
    await outbox.enqueueMessage(HANDOVER, { ...said, givenAt: ago(1000), tried: true });
    expect(await outbox.markTried(M)).toBe(true);
    await outbox.untried(M);
    expect(await outbox.moveMessageToDraft(M)).toBe("tried");
    // A record marked and nothing more, as an earlier build's send left it, with no send marked since.
    const older = newUuid();
    await plant(older, { ...(entered as object), id: older, target: NOTICE, tried: true });
    await outbox.untried(older);
    expect((await records()).map(([key, value]) => [key, (value as { tried?: unknown }).tried]).sort())
      .toEqual([[once, undefined], [twice, true], [lost, true], [M, true], [older, true]].sort());
    expect([await outbox.take(once), await outbox.take(twice), await outbox.take(lost), await outbox.take(older)]).toEqual([true, false, false, false]);
  });

  // The mark is taken off this device's own entries alone, and an id the
  // store holds nothing under changes nothing; once the pairing has ended
  // nothing is written.
  it("onlyAnEntryOfThisDeviceIsUnmarked", async () => {
    const others = new Outbox(db, OTHER);
    const theirs = await answer(sample(POLL), { at: ago(0) }, others);
    expect(await others.markTried(theirs)).toBe(true);
    await plant("stray", "a text");
    const before = await records();
    await outbox.untried(theirs);
    await outbox.untried("stray");
    await outbox.untried(newUuid());
    expect(await records()).toEqual(before);
    const mine = await answer(sample(POLL), { at: ago(0) });
    expect(await outbox.markTried(mine)).toBe(true);
    outbox.end();
    await expect(outbox.untried(mine)).rejects.toThrow("ended");
  });

  // What the flow reads at every tick of a visible tab (ruling A5) is one
  // reading: every entry, the answers that wait for John's review and their
  // number by run, of one `getAll` in one read-only transaction on the store
  // `outbox`, where there were three.
  it("oneReadingIsOneTransaction", async () => {
    await answer(sample(POLL), { at: ago(900_000) });
    await answer(sample(MENU), { at: ago(30_000) });
    await message("hi", { at: ago(0) });
    // The database's `transaction`, counted: each one opened from here on, as it was asked for.
    const opened: IDBTransaction[] = [];
    const open = db.transaction.bind(db);
    db.transaction = (...asked: Parameters<IDBDatabase["transaction"]>): IDBTransaction => {
      const tx = open(...asked);
      opened.push(tx);
      return tx;
    };
    const reading = await outbox.reading(NOW);
    expect(opened.length).toBe(1);
    expect(opened.map((tx) => [tx.mode, Array.from(tx.objectStoreNames)])).toEqual([["readonly", ["outbox"]]]);
    expect([reading.all.length, targets(reading.review), reading.notSent]).toEqual([3, [POLL], { blocking: 1, rest: 0 }]);
  });

  // The review and the counts are made of the reading's own entries, at the
  // reading's one moment: an answer that crosses its 600 s between two
  // readings is in neither at the first, and in both at the second, with
  // every entry listed at each. `review` says the same of that moment, by the
  // same function.
  it("theReviewAndTheCountsAreOfTheSameReading", async () => {
    const crossing = await answer(sample(POLL), { at: ago(599_999) });
    const young = await answer(sample(MENU), { at: ago(30_000) });
    const old = await message("hi", { at: ago(900_000) });
    const before = await outbox.reading(NOW);
    expect([ids(before.all), ids(before.review), before.notSent]).toEqual([[old, crossing, young], [], { blocking: 0, rest: 0 }]);
    const after = await outbox.reading(NOW + 1);
    expect([ids(after.all), ids(after.review), after.notSent]).toEqual([[old, crossing, young], [crossing], { blocking: 1, rest: 0 }]);
    // The entry under the review is the reading's own, and no second read's copy of it.
    expect(after.review[0]).toBe(after.all[1]);
    expect(await outbox.review(NOW + 1)).toEqual(reviewOf(after.all, NOW + 1));
    expect([reviewOf(after.all, NOW), notSentOf(after.all, NOW)]).toEqual([[], { blocking: 0, rest: 0 }]);
  });

  // Only an answer waiting for an item stands in an answer's way: a message
  // that waits for a chat does not, whatever the item an answer names.
  it("aWaitingMessageIsNoWaitingAnswer", async () => {
    await message("hi", { at: ago(0) });
    const id = await answer(sample(CHAT), { at: ago(0) });
    expect(ids((await outbox.all()).filter((entry) => entry.kind === "answer"))).toEqual([id]);
    expect((await outbox.all()).length).toBe(2);
  });

  // A pairing's commit and a revocation empty the store (db.ts), and an
  // answer begun under the old pairing must not land among the new one's:
  // its digest is still being computed when the pairing ends, and the entry
  // is never put (the coordinator's ruling on the writes after a pairing's end).
  it("anAnswerWhoseDigestComesAfterThePairingsEndIsNotKept", async () => {
    const entering = outbox.enqueueAnswer(shown(sample(POLL)), given);
    outbox.end();
    await expect(entering).rejects.toThrow("ended");
    await expect(entering).rejects.not.toBeInstanceOf(OutboxRefused);
    expect(await records()).toEqual([]);
    // The next pairing's outbox, over the same database, takes the answer.
    expect(await refused(sample(POLL), new Outbox(db, DEVICE))).toBe("kept");
  });

  it("once ended, each write is refused before it asks anything of the database", async () => {
    const kept = await answer(sample(POLL), { at: ago(0) });
    outbox.end();
    expect(ids(await outbox.all())).toEqual([kept]);
    expect(ids(await outbox.due(NOW))).toEqual([kept]);
    // Over a connection that is closed any transaction throws the database's error, so the refusal below is made before one.
    db.close();
    await expect(answer(sample(STEWARD), { key: "A", at: ago(0) })).rejects.toThrow("ended");
    await expect(outbox.remove(kept)).rejects.toThrow("ended");
    await expect(outbox.take(kept)).rejects.toThrow("ended");
    await expect(outbox.empty()).rejects.toThrow("ended");
    // A chat's message likewise: its entering, its move to a draft and its taking, each of which opens a transaction of its own.
    await expect(outbox.enqueueMessage(HANDOVER, said)).rejects.toThrow("ended");
    await expect(outbox.moveMessageToDraft(kept)).rejects.toThrow("ended");
    await expect(outbox.takeMessage(kept)).rejects.toThrow("ended");
    // A refusal of the item is still told as one.
    expect(await refused(sample(YESNO))).toBe("riskyOrProtected");
    expect(await refusedMessage({ ...HANDOVER, positron: true })).toBe("positron");
  });

  // A record no call of the outbox wrote is no entry: no read lists it, it
  // is never sent, and it stands in no answer's way. `empty` takes it with
  // the rest.
  it("aRecordThatIsNoEntryIsPassedOver", async () => {
    const entry: OutboxEntry = { id: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", kind: "answer", target: POLL, key: "1", condition: null,
      path: "screen", digest: "0".repeat(64), text: null, title: "ares-pipeline", run: "blocking", given_at: ago(900_000), hold_ms: 3000,
      shown_message_id: null };
    // Each record below carries this device's id, so that it is passed over for what it lacks and not as another device's.
    const whole = { ...entry, device_id: DEVICE };
    const strays: [string, unknown][] = [
      ["a", "a text"], ["b", null], ["c", 7], ["d", [whole]], ["e", {}],
      ["f", { ...whole, id: 7 }], ["g", { ...whole, kind: "reply" }], ["h", { ...whole, target: null }], ["i", { ...whole, key: 1 }],
      ["j", { ...whole, path: "notification" }], ["k", { ...whole, title: null }],
      ["l", { ...whole, run: "later" }], ["m", { ...whole, given_at: NOW }], ["n", { ...whole, hold_ms: "3000" }],
      ["o", { ...whole, hold_ms: 0.5 }], ["p", { ...whole, digest: 0 }], ["q", { ...whole, text: 0 }], ["r", { ...whole, condition: 0 }],
      ["s", { ...whole, shown_message_id: 0 }],
    ];
    for (const [key, value] of strays) await plant(key, value);
    expect([await outbox.all(), await outbox.due(NOW), await outbox.review(NOW), await outbox.expiredMessages(NOW)]).toEqual([[], [], [], []]);
    expect(await notSentAt(NOW)).toEqual({ blocking: 0, rest: 0 });
    const id = await answer(sample(POLL), { at: ago(0) });
    expect(ids(await outbox.all())).toEqual([id]);
    expect((await records()).length).toBe(strays.length + 1);
    await outbox.empty();
    expect(await records()).toEqual([]);
  });

  // Each entry is kept with the id of the device it was given under, and an
  // outbox reads, counts and sends the entries of its own device alone (the
  // design, 7.5: a new pairing empties the outbox). A window still on a
  // pairing another window replaced can write into the store the new pairing
  // owns; what it leaves there is no entry of the new device's: no read lists
  // it, it stands in no answer's way, and `removeOthers` takes it out, with
  // any record that names no device at all, and leaves the device's own.
  it("anEntryIsOfTheDeviceItWasGivenUnderAndNoOtherDevicesIsRead", async () => {
    const theirs = await answer(sample(POLL), { at: ago(60_000) });
    await answer(sample(STEWARD), { key: "A", at: ago(700_000) });
    expect((await records()).map(([, value]) => (value as { device_id?: unknown }).device_id)).toEqual([DEVICE, DEVICE]);
    const whole: OutboxEntry = { id: "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", kind: "answer", target: MENU, key: "1", condition: null, path: "screen",
      digest: "0".repeat(64), text: null, title: "clio-menu", run: "blocking", given_at: ago(60_000), hold_ms: 3000, shown_message_id: null };
    await plant(whole.id, whole);                                                       // a whole entry that names no device
    expect(ids(await outbox.all())).not.toContain(whole.id);

    const next = new Outbox(db, OTHER);
    expect([await next.all(), await next.due(NOW), await next.review(NOW), await notSentAt(NOW, next)]).toEqual([[], [], [], { blocking: 0, rest: 0 }]);
    const mine = await answer(sample(POLL), { at: ago(0) }, next);                       // the other device's answer to the poll is not in its way
    expect([ids(await next.all()), ids(await outbox.all()).includes(theirs), (await records()).length]).toEqual([[mine], true, 4]);
    await next.removeOthers();
    expect(await records()).toEqual([[mine, { ...(await next.all())[0], device_id: OTHER }]]);
    expect(await outbox.all()).toEqual([]);
  });

  // An answer was kept while its item was a personal one, under the asker's
  // title; the item is a Positron item now, and its title is text the store
  // may not hold (C1.6; the design, 7.3). `withholdTitle` rewrites the title
  // of every record that names the item to the item's id, in one
  // transaction, whatever device the record is of, and leaves every other
  // key and every other record as it was.
  it("theTitleOfAnItemTurnedPositronLeavesTheStore", async () => {
    const poll = await answer(sample(POLL), { at: ago(60_000) });
    const menu = await answer(sample(MENU), { at: ago(30_000) });
    const theirs = await answer(sample(POLL), { at: ago(10_000) }, new Outbox(db, OTHER));
    const before = await records();
    expect(before.map(([, value]) => (value as { title: string }).title)).toEqual(expect.arrayContaining(["ares-pipeline", sample(MENU).asker.title]));
    await outbox.withholdTitle(POLL);
    const after = new Map(await records());
    for (const [key, value] of before) {
      const was = value as Record<string, unknown>;
      expect(after.get(key), String(key)).toEqual(key === menu ? was : { ...was, title: POLL });
    }
    expect([after.size, (await outbox.all()).find((entry) => entry.id === poll)?.title]).toEqual([3, POLL]);
    expect(JSON.stringify([...after.values()].filter((value) => (value as { target: string }).target === POLL))).not.toContain("ares-pipeline");
    expect([poll, theirs].every((id) => (after.get(id) as { title: string }).title === POLL)).toBe(true);
    // Once the pairing has ended it writes nothing, as every write.
    outbox.end();
    await expect(outbox.withholdTitle(MENU)).rejects.toThrow("ended");
  });

  // An entry whose time cannot be read was given the device cannot tell
  // when, so it never goes by itself: an answer waits for review, a message
  // goes back to its composer, at whatever `now`.
  it("anEntryWhoseTimeCannotBeReadNeverGoesByItself", async () => {
    const answered: OutboxEntry = { id: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", kind: "answer", target: POLL, key: "1", condition: null,
      path: "screen", digest: "0".repeat(64), text: null, title: "ares-pipeline", run: null, given_at: "2026-02-30T00:00:00.000Z",
      hold_ms: 3000, shown_message_id: null };
    await plant(answered.id, { ...answered, device_id: DEVICE });
    const said = await message("hi", { at: "yesterday" });
    for (const now of [NOW, 0, NOW + 86_400_000]) {
      expect(await outbox.due(now)).toEqual([]);
      expect(ids(await outbox.review(now))).toEqual([answered.id]);
      expect(ids(await outbox.expiredMessages(now))).toEqual([said]);
      expect(await notSentAt(now)).toEqual({ blocking: 0, rest: 1 });
    }
  });
});
