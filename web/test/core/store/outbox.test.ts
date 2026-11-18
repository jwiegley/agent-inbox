// The outbox's store (the design, 7.5; S9.5): the routine answers of personal
// items given while hera could not be reached, each the record under its id
// of the store `outbox`, with the digest of the version John was shown, and
// the 600 s, either way of the clock, that decide whether one goes by itself.
//
// A test under a Swift test's name is that test translated, from
// OutboxTests.swift or OutboxContractTests.swift, with the same inputs and
// the same expected values; the first four are the plan's own (two of them
// under a name the Swift has too), and the last group is this client's.
// Where the Swift reads `[.blocking: 1]`, the counts here are both runs, a 0
// for the one with none.
//
// This plan enters answers only: a chat message's entering is W3's. So where
// a Swift test enters a message, the message is planted here as the record
// its entering will keep (`message`), and the reads are held to it; the
// Swift's lines on the entering itself (a second message under an id, a
// Positron chat's, a chat that gives no title) are W3's, with the entering.
//
// Every character outside ASCII is written as its escape.
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import { digestOfItem } from "../../../src/core/digest";
import { ItemCopies } from "../../../src/core/item/copies";
import type { Shown } from "../../../src/core/item/copies";
import { committed, openDb, requested } from "../../../src/core/store/db";
import { OUTBOX_WINDOW_MS, Outbox, OutboxRefused } from "../../../src/core/store/outbox";
import type { OutboxEntry } from "../../../src/core/store/outbox";
import { decodeEvent } from "../../../src/core/wire/events";
import { newUuid } from "../../../src/core/wire/ids";
import { decodeItem, withheldForm } from "../../../src/core/wire/item";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { formatWireTime } from "../../../src/core/wire/time";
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

const given = { key: "1", condition: null, path: "screen" as const, answerId: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", givenAt: "2026-11-07T22:20:05.123Z", holdMs: 3000 };

// The Swift tests' `now`, 2026-11-07T22:20:05.000Z, and the moment `millis` before it, in the wire's form.
const NOW = T0;
const ago = (millis: number): string => formatWireTime(NOW - millis);
const ahead = (millis: number): string => formatWireTime(NOW + millis);

let db: IDBDatabase;
let outbox: Outbox;

beforeEach(async () => {
  db = await openDb(new IDBFactory());
  outbox = new Outbox(db, DEVICE);
});

// Answers `it` with `key` at `at`, under `id`, on the screen, and gives the id back.
async function answer(it: Item, p: { key?: string; id?: string; at: string }, into: Outbox = outbox): Promise<string> {
  const id = p.id ?? newUuid();
  await into.enqueueAnswer(shown(it), { key: p.key ?? "1", condition: null, path: "screen", answerId: id, givenAt: p.at, holdMs: 3000 });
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

// A message to the sample's chat waiting in the outbox, given at `at` under
// `id`: the record its entering will keep (W3), planted. It gives the id back.
async function message(text: string, p: { id?: string; at: string; holdMs?: number }): Promise<string> {
  const chat = sample(CHAT), id = p.id ?? newUuid();
  const entry: OutboxEntry = { id, kind: "message", target: chat.id, key: null, condition: null, path: null, digest: null, text,
    title: "ingest-worker-3", run: "rest", given_at: p.at, hold_ms: p.holdMs ?? 3000, shown_message_id: null };
  await plant(id, { ...entry, device_id: DEVICE });
  return id;
}

// Every record of the store `outbox` as IndexedDB holds it, as [key, value], in the keys' order.
async function records(over: IDBDatabase = db): Promise<[IDBValidKey, unknown][]> {
  const store = over.transaction("outbox").objectStore("outbox");
  const keys = requested(store.getAllKeys()), values = requested(store.getAll());
  const kept: unknown[] = await values;
  return (await keys).map((key, index) => [key, kept[index]]);
}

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
    expect(await outbox.notSentCounts(at + 600_000)).toEqual({ blocking: 1, rest: 0 });
  });
});

describe("OutboxTests.swift", () => {
  // The Swift's third line, a Positron chat's message, is
  // aPositronChatTakesNoMessage's, owed by W3 with the entering of a message.
  it("refusesWhatItMustNotHold", async () => {
    await expect(answer(sample(YESNO), { at: ago(0) })).rejects.toMatchObject({ why: "riskyOrProtected" });
    await expect(answer(sample(POSITRON), { at: ago(0) })).rejects.toMatchObject({ why: "positron" });
    expect(await records()).toEqual([]);
  });

  it("tenMinuteWindow", async () => {
    await answer(sample(POLL), { at: ago(599_000) });
    await answer(sample(STEWARD), { key: "A", at: ago(600_000) });
    await message("hi", { at: ago(601_000) });
    expect(targets(await outbox.due(NOW))).toEqual([POLL]);
    expect(targets(await outbox.review(NOW))).toEqual([STEWARD]);
    expect(await outbox.notSentCounts(NOW)).toEqual({ blocking: 1, rest: 0 });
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
  // new answer. The Swift's last lines, that a chat takes any number of
  // messages, are the entering's, W3's; here two messages of one chat are
  // read back.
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

  // An id already in the outbox is an error, whichever item the second entry
  // names, and the entry under it keeps what it was given with. The error is
  // the database's own, as the Swift's is. The Swift's two messages entered
  // under an id kept are the entering's, W3's; that an answer is refused
  // under a message's id is this client's line.
  it("anIdIsKeptOnce", async () => {
    const answerId = await answer(sample(POLL), { key: "1", at: ago(60_000) });
    await expect(answer(sample(STEWARD), { key: "A", id: answerId, at: ago(0) })).rejects.toMatchObject({ name: "ConstraintError" });
    const messageId = await message("first", { at: ago(60_000) });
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
      answerId: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", givenAt: ago(5_000), holdMs: 6000 });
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

  // An item that gives no title is named by its id, and an item in no run
  // keeps none. The Swift's line on a chat without a title is the entering
  // of a message's, W3's.
  it("anEntryWithoutTitleOrRun", async () => {
    const poll = sample(POLL);
    await answer({ ...poll, asker: { ...poll.asker, title: null }, stream: null }, { at: ago(0) });
    const entries = await outbox.all();
    expect(entries.map((entry) => entry.title)).toEqual(["qna:2b3b5c56de32"]);
    expect(entries.map((entry) => entry.run)).toEqual([null]);
  });

  // John's text and condition come back code unit for code unit (C0.4): a
  // decomposed and a precomposed e with an acute accent, the Angstrom sign
  // and the A with a ring, a CRLF, a tab, spaces at both ends, a character
  // outside the Basic Multilingual Plane, quotes and a backslash.
  it("textIsKeptByteForByte", async () => {
    const text = " Cafe\u0301 caf\u00E9\r\n\tline two \u{1D11E} \"quoted\" \\ end  ";
    const condition = "only if \u212B or \u00C5 ";
    await outbox.enqueueAnswer(shown(sample(STEWARD)), { key: "A", condition, path: "screen", answerId: newUuid(), givenAt: ago(0), holdMs: 3000 });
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
    expect(await outbox.notSentCounts(NOW)).toEqual({ blocking: 1, rest: 1 });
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

    const counts = await outbox.notSentCounts(NOW);
    expect(counts).toEqual({ blocking: 2, rest: 2 });
    expect(counts.blocking + counts.rest).toBe((await outbox.review(NOW)).length);
    expect(await outbox.notSentCounts(NOW - 600_000)).toEqual({ blocking: 0, rest: 0 });
    // 1,000 s before `now`, the answer given 970 s after that is dated beyond
    // the window and counts; those given 100 s after it are due.
    expect(await outbox.notSentCounts(NOW - 1_000_000)).toEqual({ blocking: 1, rest: 0 });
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
    expect(await outbox.notSentCounts(NOW)).toEqual({ blocking: 0, rest: 0 });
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
      answerId: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", givenAt: ago(700_000), holdMs: 6000 });
    await message("Keep it greppable.", { id: "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", at: ago(60_000), holdMs: 0 });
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
    // A refusal of the item is still told as one.
    expect(await refused(sample(YESNO))).toBe("riskyOrProtected");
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
    expect(await outbox.notSentCounts(NOW)).toEqual({ blocking: 0, rest: 0 });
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
    expect([await next.all(), await next.due(NOW), await next.review(NOW), await next.notSentCounts(NOW)]).toEqual([[], [], [], { blocking: 0, rest: 0 }]);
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
      expect(await outbox.notSentCounts(now)).toEqual({ blocking: 0, rest: 1 });
    }
  });
});
