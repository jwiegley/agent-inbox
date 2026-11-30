// The questions pinned over a chat's composer (the system design's S7.1,
// S7.8, S6.8): which of the stream's items a chat pins, and which of them
// stay pinned while its screen is open, at most one of them resolved. Groups
// of tests, each named for where its tests come from.
//
// The first is the plan's own case. Each of the others is a Swift file's
// tests translated, each under its Swift name: the Swift's fixture streams
// are the samples stream-basic and declared-basic, each of their events read
// by decodeEvent as a sync serves it; `ChatModel.pinnedItems(for:in:)` and
// `ChatModel.pinned(open:drawn:stored:)` are `pinnedItems` and `pinned`; a
// moment is a number of milliseconds; and a Swift test changes an item in
// place where here the item is copied with the change.
//
// The last group is DeclaredShapesContractTests.swift's test of a chat that
// a declaration makes blocking, which is the stream's and the row's: it
// stands here because the chat plan closes it with the questions a chat
// pins, a menu of whose session is blocking through its own row while the
// chat itself is blocking only when declared so (S7.6).
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7", the timer of a deadline's mark "\u23F2".
import { describe, expect, it } from "vitest";
import { pinned, pinnedItems } from "../../../src/core/chat/pinned";
import { headerLines } from "../../../src/core/item/headerLine";
import { itemScreen } from "../../../src/core/item/itemScreen";
import { NO_MARKS, runOf } from "../../../src/core/stream/local";
import { StreamModel } from "../../../src/core/stream/model";
import type { StreamRow } from "../../../src/core/stream/model";
import { Pass, advanceNext } from "../../../src/core/stream/pass";
import { presentRow } from "../../../src/core/stream/row";
import { rowActions } from "../../../src/core/stream/rowActions";
import { decodeEvent } from "../../../src/core/wire/events";
import { decodeItem, withheldForm } from "../../../src/core/wire/item";
import type { Asker, Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { T0 } from "../../support/keys";
import { fixture } from "../../support/node";
import { itemEvent } from "../../support/pages";

const LA = "America/Los_Angeles";

// A decoded sample, with the keys of `overrides` in place of its own.
function item(name: string, overrides: Partial<Item> = {}): Item {
  return { ...decodeItem(parseJson(fixture(name))), ...overrides };
}

// The items of the sample `name` (stream-basic, declared-basic) as a sync
// serves them, in the order of its events: each event's sample with the
// event's seq as its own and no context (Fixtures.manifestItems).
function manifest(name: string): Item[] {
  return (parseJson(fixture(name)) as { events: { seq: number; item: string }[] }).events.map((entry) => {
    const event = decodeEvent(parseJson(JSON.stringify(itemEvent(entry.seq, entry.item, { context: null }))));
    if (event.payload.type !== "item") throw new Error("the sample " + entry.item + " did not read as an item");
    return event.payload.item;
  });
}

const STREAM = manifest("stream-basic"), DECLARED = manifest("declared-basic");

// The item `id` of `items`, with the keys of `overrides` in place of its own.
function from(items: Item[], id: string, overrides: Partial<Item> = {}): Item {
  const found = items.find((one) => one.id === id);
  if (found === undefined) throw new Error("the sample has no item " + id);
  return { ...structuredClone(found), ...overrides };
}

// `of` with the keys of `over` in place of its asker's.
const withAsker = (of: Item, over: Partial<Asker>): Item => ({ ...of, asker: { ...of.asker, ...over } });

const ids = (items: readonly Item[]): string[] => items.map((one) => one.id);

// The Swift tests' chat, ingest-worker-3's, and the page that is a chat by its kind.
const TALK = "chat:48d63b54-1793914207", PAGE = "page:fedcba9876543210fedcba9876543210";
// ingest-worker-2's two questions, a yes or no asked in prose and a permission dialog, and its session.
const PROSE_YESNO = "qna:4a5b6c7d8e9f", PERMISSION = "qna:9f3c0d1e2a4b", WORKER = "c3d4e5f6-1794010000";
// The declared stream's items (DeclaredIDs).
const DECLARED_POLL = "ask:3f2b8c1d-6a4e-4f70-9b21-5c8d7e6f0a14", DECLARED_ROUTINE = "ask:7a1c5e9d-2b4f-4c6a-8d0e-1f3a5b7c9d2e";
const DECLARED_MENU = "qna:5d6e7f8a9b0c", DECLARED_CHAT = "chat:d5e6f7a8-1794050000", DECLARED_HELD = "page:95b451e65285445e2e6fbec520065016";
const ARES_SESSION = "0a1b2c3d-1794000000";

describe("the questions a chat pins: the plan's own cases", () => {
  it("aSessionsChatPinsItsOpenPollsAndAStewardsChatItsQuestions", () => {
    const all = [item("c17-poll"), item("d3-permission"), item("c17-steward"), item("notice-stall"), item("c17-poll", { id: "qna:000000000001", stream: null })];
    expect(pinnedItems(item("prose-chat"), all).map((i) => i.id)).toEqual(["qna:2b3b5c56de32"]);      // ares-pipeline's poll; its closed one is not pinned
    const stewards = item("prose-chat", { asker: { ...item("c17-steward").asker } });
    expect(pinnedItems(stewards, all).map((i) => i.id)).toEqual(["stq:nix-steward:nix-4"]);
    expect(pinnedItems(item("prose-chat", { asker: { ...item("prose-chat").asker, session_id: null } }), all)).toEqual([]);
  });
});

describe("the questions a chat pins: this client's own cases", () => {
  // A steward's chat pins the steward's questions, the items whose id begins
  // `stq:`, and nothing else that names the steward: not a menu open in the
  // steward's own session, which is its session's to pin.
  it("aStewardsChatPinsNoOtherItemThatNamesItsSteward", () => {
    const steward = item("c17-steward").asker;
    const menu = item("c17-poll", { asker: { ...steward } });
    const stewards = item("prose-chat", { asker: { ...steward } });
    expect(ids(pinnedItems(stewards, [menu, item("c17-steward")]))).toEqual(["stq:nix-steward:nix-4"]);
    // A chat of that session that names no steward pins by the session: the menu, and the steward's question too, a poll of that session by its kind.
    expect(ids(pinnedItems(item("prose-chat", { asker: { ...steward, steward: null } }), [menu, item("c17-steward")]))).toEqual([menu.id, "stq:nix-steward:nix-4"]);
  });

  // The questions are given back as they were handed in, the same objects, and neither list handed in is changed.
  it("whatIsPinnedIsWhatWasHandedIn", () => {
    const open = [item("c17-poll"), item("d3-permission")];
    const closed = { ...open[0]!, stream: null };
    const drawn = [...open], stored = [closed];
    const kept = pinned([open[1]!], drawn, stored);
    expect([kept[0] === closed, kept[1] === open[1], drawn, stored]).toEqual([true, true, open, [closed]]);
  });
});

describe("the questions a chat pins: ChatModelTests.swift", () => {
  // The pinned half; the pane half is the model's (modelRead.test.ts).
  it("paneChatsAndPinnedBars", () => {
    const stewardChat = withAsker(from(STREAM, TALK), { steward: "ingest-steward" });
    expect(ids(pinnedItems(stewardChat, STREAM))).toEqual(["stq:ingest-steward:ingest-2"]);
  });
});

describe("the questions a chat pins: ChatModelContractTests.swift", () => {
  // A question as the store holds it once it resolved: out of the stream, answered, its last change at `seq`, on the line `text`.
  function resolved(of: Item, seq: number, text: string): Item {
    return { ...of, stream: null, state: "answered", seq, reason: { code: "answered", text, at: "2026-11-07T22:20:05.000Z" } };
  }

  it("pinnedBarsAreTheOpenQuestionsOfTheSessionOrTheSteward", () => {
    const items = STREAM;
    const pinnedIds = (chat: Item, among: Item[]): string[] => ids(pinnedItems(chat, among));
    // A session's polls and yes/no items, in the order given.
    expect(pinnedIds(withAsker(from(STREAM, TALK), { session_id: WORKER }), items)).toEqual([PROSE_YESNO, PERMISSION]);
    // Not its notices.
    expect(pinnedIds(withAsker(from(STREAM, TALK), { session_id: "d4e5f6a7-1794012000" }), items)).toEqual(["qna:c1c2c3c4c5c6"]);
    // Not a question that left the stream: the page's session has only an answered one.
    expect(pinnedIds(from(STREAM, PAGE), items)).toEqual([]);
    const left = items.map((one) => (one.id === PROSE_YESNO ? { ...one, stream: null } : one.id === PERMISSION ? { ...one, state: "refused" } : one));
    // A question refused while still in the stream stays pinned.
    expect(pinnedIds(withAsker(from(STREAM, TALK), { session_id: WORKER }), left)).toEqual([PERMISSION]);
    // A steward's chat pins its own questions only, whatever its session, and only while they are in the stream.
    expect(pinnedIds(withAsker(from(STREAM, TALK), { steward: "nix-steward", session_id: WORKER }), items)).toEqual(["stq:nix-steward:nix-4"]);
    const decided = items.map((one) => (one.id === "stq:ingest-steward:ingest-2" ? { ...one, stream: null, state: "answered" } : one));
    expect(pinnedIds(withAsker(from(STREAM, TALK), { steward: "ingest-steward" }), decided)).toEqual([]);
    expect(pinnedIds(withAsker(from(STREAM, TALK), { session_id: null }), items)).toEqual([]);
  });

  // The ruling on the pinned questions: a question pinned while John reads
  // the chat keeps its place once it leaves the stream, as the store holds
  // it, its bar resolved with Next (S6.8), until the screen closes, or until
  // a question is pinned after it; questions pinned later come after the
  // ones drawn.
  it("aPinnedQuestionThatResolvesKeepsItsPlaceWithNext", () => {
    const items = STREAM;
    const chat = withAsker(from(STREAM, TALK), { session_id: WORKER });
    const open = pinnedItems(chat, items);
    expect(ids(open)).toEqual([PROSE_YESNO, PERMISSION]);
    expect(pinned(open, [], [])).toEqual(open);
    const [first, second] = [open[0]!, open[1]!];

    // The first resolves elsewhere: it leaves the stream, and the store holds it answered.
    const answered: Item = { ...first, stream: null, state: "answered",
      reason: { code: "answered_in_pane", text: "Answered in the pane: B", at: "2026-11-07T22:20:05.000Z" } };
    const rest = pinnedItems(chat, items.map((one) => (one.id === answered.id ? answered : one)));
    expect(ids(rest)).toEqual([PERMISSION]);
    const kept = pinned(rest, open, [answered]);
    expect(kept).toEqual([answered, second]);
    const screen = itemScreen({ item: answered, shownVersion: answered, nowMs: T0, timeZone: LA, size: "standard", local: NO_MARKS });
    expect(screen.bar).toEqual({ type: "resolved", line: "Answered in the pane: B" });

    // It stays while nothing follows it, however often the stream is read again.
    expect(pinned(rest, kept, [answered])).toEqual(kept);
    // A question pinned later comes after the ones drawn, and the question that had resolved before it leaves the
    // pinned place; one the store no longer holds out of the stream goes too.
    const later = from(STREAM, PROSE_YESNO, { id: "qna:0a0b0c0d0e0f" });
    expect(pinned([later, ...rest], kept, [answered])).toEqual([second, later]);
    expect(pinned(rest, kept, [])).toEqual([second]);
    expect(pinned(rest, kept, [first])).toEqual([second]);
  });

  // At most one resolved question keeps its place above the composer, the
  // newest. A question that resolved earlier leaves the pinned place when a
  // later one resolves or when a new one is pinned; with nothing after it,
  // it stays until the screen closes.
  it("atMostOneResolvedQuestionKeepsItsPlaceTheNewest", () => {
    const chat = withAsker(from(STREAM, TALK), { session_id: WORKER });
    const open = pinnedItems(chat, STREAM);
    expect(open).toHaveLength(2);
    const [first, second] = [open[0]!, open[1]!];
    expect(first.id).not.toBe(second.id);
    const firstDone = resolved(first, 2001, "Answered 1 \u00B7 4 s"), secondDone = resolved(second, 2002, "Answered (text)");

    // Two resolved in order: the first keeps its place beside the open one; once the second resolves, it alone stays.
    const one = pinned([second], open, [firstDone]);
    expect(one).toEqual([firstDone, second]);
    const two = pinned([], one, [firstDone, secondDone]);
    expect(two).toEqual([secondDone]);
    // Nothing follows: it stays, read after read, until the screen closes.
    expect(pinned([], two, [secondDone])).toEqual(two);
    expect(pinned([], two, [firstDone, secondDone]), "one that left never comes back").toEqual(two);

    // A resolved one and a newly pinned open one: the resolved one leaves, and the new one is pinned alone.
    const asked = from(STREAM, PROSE_YESNO, { id: "qna:0a0b0c0d0e0f" });
    expect(pinned([asked], two, [secondDone])).toEqual([asked]);
    expect(pinned([second, asked], one, [firstDone])).toEqual([second, asked]);

    // Two that resolve between one reading of the stream and the next: the newest alone, by the `seq` of its last
    // change, and by its place where those are equal.
    expect(pinned([], open, [firstDone, secondDone])).toEqual([secondDone]);
    const firstLater = resolved(first, 2003, "Answered 1 \u00B7 4 s");
    expect(pinned([], open, [firstLater, secondDone])).toEqual([firstLater]);
    const sameSeq = resolved(first, 2002, "Answered 1 \u00B7 4 s");
    expect(pinned([], open, [sameSeq, secondDone])).toEqual([secondDone]);

    // One that resolves as a new one is pinned has not been shown resolved yet: it keeps its place, as the newest,
    // beside the new one, and leaves when that one resolves or another is pinned.
    const both = pinned([asked], [first], [firstDone]);
    expect(both).toEqual([firstDone, asked]);
    expect(pinned([asked], both, [firstDone])).toEqual(both);
    const askedDone = resolved(asked, 2004, "Answered in the pane: 2");
    expect(pinned([], both, [firstDone, askedDone])).toEqual([askedDone]);
    expect(pinned([asked, second], both, [firstDone])).toEqual([asked, second]);

    // A resolved question that returns to the stream, as after the Undo of its held answer, is open in its place again.
    expect(pinned([first, second], one, [])).toEqual([first, second]);
  });

  // The chat screen keeps of a Positron chat only its withheld form (C1.6).
  // The form keeps the chat's session and its steward, so it pins the same
  // questions as the whole copy.
  it("aPositronChatsWithheldFormPinsWhatItsWholeCopyPins", () => {
    const pinnedIds = (chat: Item): string[] => ids(pinnedItems(chat, STREAM));
    const session = withAsker(from(STREAM, TALK, { positron: true }), { title: "ingest-worker-3", session_id: WORKER });
    const steward = withAsker(from(STREAM, TALK, { positron: true }), { title: "nix-steward", steward: "nix-steward" });
    for (const whole of [session, steward]) {
      const withheld = withheldForm(whole);
      expect([withheld.withheld, withheld.asker.title]).toEqual([true, null]);
      expect(pinnedIds(whole)).not.toEqual([]);
      expect(pinnedIds(withheld)).toEqual(pinnedIds(whole));
    }
  });
});

describe("the questions a chat pins: DeclaredPollContractTests.swift", () => {
  it("itIsPinnedInItsSessionsChatAsAMenuIs", () => {
    const ares = withAsker(from(DECLARED, DECLARED_CHAT), { session_id: ARES_SESSION });
    expect(ids(pinnedItems(ares, DECLARED))).toEqual([DECLARED_POLL]);   // not the withdrawn card of that session
    const ledger = withAsker(from(DECLARED, DECLARED_CHAT), { session_id: "b2c3d4e5-1794030000" });
    expect(ids(pinnedItems(ledger, DECLARED))).toEqual([DECLARED_ROUTINE]);
    expect(pinnedItems(from(DECLARED, DECLARED_CHAT), DECLARED)).toEqual([]);
  });
});

describe("a chat a declaration makes blocking: DeclaredShapesContractTests.swift", () => {
  // The ids of the items a section's rows stand for.
  const idsOf = (rows: readonly StreamRow[]): string[] => rows.flatMap((row) => (row.type === "item" ? [row.item.id] : []));

  // The Swift's aBlockingChatIsDrawnInTheBlockingRun, under J82's rule: the
  // page is laid out by kind, so a chat that a declaration makes blocking
  // stands among the chats, and what tells it from another chat is its
  // run's mark on its row and the word in its label.
  it("aBlockingChatIsDrawnAmongTheChatsWithItsRunsMark", () => {
    const model = new StreamModel(() => T0);
    const items = DECLARED;
    const sections = (): string[][] => {
      const shown = model.view.get().sections;
      return [idsOf(shown.questions), idsOf(shown.chats), idsOf(shown.notices)];
    };
    const laidOut = [[DECLARED_ROUTINE, DECLARED_MENU, DECLARED_POLL], [DECLARED_CHAT], [DECLARED_HELD]];
    model.update(items, null, null, NO_MARKS);
    expect(sections()).toEqual(laidOut);
    // The run comes from the item's `stream` alone, and moves no row: the chat still declared blocking, served in the rest.
    const moved = items.map((one) => (one.id === DECLARED_CHAT ? from(DECLARED, DECLARED_CHAT, { stream: "rest" }) : one));
    model.update(moved, null, null, NO_MARKS);
    expect(sections()).toEqual(laidOut);
    expect([runOf(from(DECLARED, DECLARED_CHAT)), runOf(from(DECLARED, DECLARED_CHAT, { stream: "rest" }))]).toEqual(["blocking", "rest"]);

    const chat = from(DECLARED, DECLARED_CHAT);
    const row = presentRow(chat, NO_MARKS, T0, LA);
    expect([row.kindLabel, row.bang, row.marks, row.dimmed]).toEqual(["CHAT", false, [{ kind: "deadline", when: "15:20" }], null]);
    expect(row.accessibilityLabel).toBe("Chat, blocking, ares-eval, on hera, 3 minutes ago. What should the eval's pass mark be, and why?. \u23F2 15:20");
    expect(headerLines(chat, T0, LA).status).toBe("Waiting for you for 3 min");
    const actions = rowActions(chat, NO_MARKS, true, false);
    expect([actions.trailing[0], actions.trailingFullSwipe]).toEqual([{ type: "doneForNow" }, false]);   // it asks something: no full swipe closes it
    expect(advanceNext([chat.id], new Map([[chat.id, chat]]), new Pass(), new Set(), new Set())).toBe(chat.id);

    // Once the declaration has ended.
    const ended = from(DECLARED, DECLARED_CHAT, { shape: "derived", blocking: { value: false, how: null, blocks: null }, deadline: null, stream: "rest" });
    model.update(items.map((one) => (one.id === DECLARED_CHAT ? ended : one)), null, null, NO_MARKS);
    expect(sections()).toEqual(laidOut);
    const after = presentRow(ended, NO_MARKS, T0, LA);
    expect(after.accessibilityLabel).toBe("Chat, ares-eval, on hera, 3 minutes ago. What should the eval's pass mark be, and why?");
    expect(after.marks).toEqual([]);
  });
});
