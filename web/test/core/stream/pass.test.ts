// The pass (S5.7): what John has set aside since he opened an item from the
// list, and where the item screen goes from the item it shows. Four groups of
// tests.
//
// The first is the plan's own two cases. The second and the third are
// PassTests.swift and PassContractTests.swift: the fixture stream is the
// sample stream-basic, each of its events read by decodeEvent as a sync
// serves it; a moment is a number of milliseconds, and a zone its IANA name;
// the items are a Map by id, the hosts that `next` passes over a Set, and
// the gateway's count for each host a record, as `counts.unreachable` is
// decoded. The last group is this client's own.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7".
import { describe, expect, it } from "vitest";
import { Pass, advanceNext, advancePrevious, onwardFrom, position } from "../../../src/core/stream/pass";
import { decodeEvent } from "../../../src/core/wire/events";
import { hasUnknownValues } from "../../../src/core/wire/item";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { fixture } from "../../support/node";
import { itemEvent } from "../../support/pages";

// Items of the sample: two routine polls on hera, a yes/no on andoria-08, a
// poll and a notice on clio, the chat on hera whose turn is John's, and a
// second chat, a page's, also John's.
const heraA = "qna:2b3b5c56de32", heraB = "qna:7d0e4b1c9a2f", andoria = "qna:4a5b6c7d8e9f", clioPoll = "qna:c1c2c3c4c5c6";
const clioNotice = "page:00112233445566778899aabbccddeeff", chatId = "chat:48d63b54-1793914207";
const pageChat = "page:fedcba9876543210fedcba9876543210";
// An id of no item.
const stranger = "qna:0a0a0a0a0a0a";

// The sample stream-basic: the log's events, each naming the sample of its item.
const BASIC = parseJson(fixture("stream-basic")) as { events: { seq: number; item: string }[] };

// The sample's items by id, as a sync serves them: each event's sample with
// the event's seq as its own and no context, read by decodeEvent
// (Fixtures.streamBasicItems).
function fixtureItems(): Map<string, Item> {
  const items = new Map<string, Item>();
  for (const entry of BASIC.events) {
    const event = decodeEvent(parseJson(JSON.stringify(itemEvent(entry.seq, entry.item, { context: null }))));
    if (event.payload.type !== "item") throw new Error("the sample " + entry.item + " did not read as an item");
    items.set(event.payload.item.id, event.payload.item);
  }
  return items;
}

// The item `id` of `items`.
function itemOf(items: ReadonlyMap<string, Item>, id: string): Item {
  const found = items.get(id);
  if (found === undefined) throw new Error("the sample stream-basic has no item " + id);
  return found;
}

// The sample's items with `change` made to the item `id`.
function changing(id: string, change: (item: Item) => Item, items: Map<string, Item> = fixtureItems()): Map<string, Item> {
  items.set(id, change(itemOf(items, id)));
  return items;
}

// `item` with its chat's turn as `turn`; an item with no chat stays as it is.
function withTurn(item: Item, turn: string): Item {
  return item.chat === null ? item : { ...item, chat: { ...item.chat, turn } };
}

// `item` on `host`.
function onHost(item: Item, host: string): Item {
  return { ...item, asker: { ...item.asker, host } };
}

// The sample's items with the chats `ids` held by the agent.
function agentHolds(...ids: string[]): Map<string, Item> {
  const items = fixtureItems();
  for (const id of ids) changing(id, (one) => withTurn(one, "agent"), items);
  return items;
}

// A pass that skipped these ids.
function passOf(given: { skipping?: string[] } = {}): Pass {
  const pass = new Pass();
  for (const id of given.skipping ?? []) pass.skip(id);
  return pass;
}

// advanceNext over the sample's items, a new pass, every host reachable and nothing excluded, but where others are given.
function next(order: string[], given: { items?: ReadonlyMap<string, Item>; pass?: Pass; unreachable?: string[]; excluded?: string[] } = {}): string | null {
  return advanceNext(order, given.items ?? fixtureItems(), given.pass ?? new Pass(), new Set(given.unreachable ?? []), new Set(given.excluded ?? []));
}

describe("the pass (S5.7)", () => {
  it("nextFollowsTheOrder", () => {
    // b skipped, c excluded, d a chat whose turn is the agent's.
    const sample = fixtureItems();
    const a = "qna:aaaaaaaaaaaa", b = "qna:bbbbbbbbbbbb", c = "qna:cccccccccccc", d = "chat:dddddddd-1793914207";
    const items = new Map<string, Item>([
      [a, { ...itemOf(sample, heraA), id: a }], [b, { ...itemOf(sample, heraA), id: b }], [c, { ...itemOf(sample, heraA), id: c }],
      [d, withTurn({ ...itemOf(sample, chatId), id: d }, "agent")],
    ]);
    const order = [a, b, c, d];
    const pass = new Pass();
    pass.skip(b);
    expect(advanceNext(order, items, pass, new Set(), new Set([c]))).toBe(a);
    pass.skip(a);
    expect(advanceNext(order, items, pass, new Set(), new Set([c]))).toBeNull();
    // An id the items lack is not passed over.
    expect(advanceNext([...order, stranger], items, pass, new Set(["hera"]), new Set([c]))).toBe(stranger);
    expect(advancePrevious(b, order)).toBe(a);
    expect(advancePrevious(a, order)).toBeNull();
    expect(position(c, order, 44)).toBe("3 of 44");
  });
});

describe("PassTests.swift", () => {
  const order = ["qna:2b3b5c56de32", "qna:7d0e4b1c9a2f", "qna:4a5b6c7d8e9f", "qna:9f3c0d1e2a4b", "stq:ingest-steward:ingest-2",
    "stq:nix-steward:nix-4", "qna:c1c2c3c4c5c6", "page:0123456789abcdef0123456789abcdef", "chat:48d63b54-1793914207",
    "page:fedcba9876543210fedcba9876543210", "page:00112233445566778899aabbccddeeff"];

  it("nextFollowsTheOrder", () => {
    const items = fixtureItems();
    const pass = new Pass();
    expect(advanceNext(order, items, pass, new Set(["clio"]), new Set())).toBe("qna:2b3b5c56de32");
    pass.skip("qna:2b3b5c56de32");
    expect(advanceNext(order, items, pass, new Set(["clio"]), new Set(["qna:7d0e4b1c9a2f"]))).toBe("qna:4a5b6c7d8e9f");
    expect(advancePrevious("qna:4a5b6c7d8e9f", order)).toBe("qna:7d0e4b1c9a2f");
    expect(position("qna:4a5b6c7d8e9f", order, 11)).toBe("3 of 11");
  });

  it("nextPassesOverChatsTheAgentHolds", () => {
    const items = agentHolds("chat:48d63b54-1793914207");
    const pass = new Pass();
    for (const id of order.slice(0, 8)) pass.skip(id);
    expect(advanceNext(order, items, pass, new Set(["clio"]), new Set())).toBe("page:fedcba9876543210fedcba9876543210");
  });

});

describe("PassContractTests.swift", () => {
  // Pass

  // The Swift's Pass is a value that is Equatable and Sendable, which it
  // holds by compiling; here a pass is an object, and two passes are equal as
  // values when their two sets hold the same ids.
  it("aNewPassHoldsNothingAndPassesAreEqualOnlyWhenTheyHoldTheSame", () => {
    expect(new Pass().skipped.size).toBe(0);
    expect(new Pass()).toEqual(new Pass());
    expect(passOf({ skipping: [heraA, heraB] })).toEqual(passOf({ skipping: [heraB, heraA] }));
    expect(passOf({ skipping: [heraA] })).not.toEqual(new Pass());
    expect(passOf({ skipping: [heraA] })).not.toEqual(passOf({ skipping: [heraB] }));
  });

  it("skippingFillsItsSetOnceEach", () => {
    const pass = new Pass();
    pass.skip(heraA);
    pass.skip(heraB);
    pass.skip(heraA);
    expect(pass.skipped).toEqual(new Set([heraA, heraB]));
  });

  // next

  it("nextStartsFromTheTopEachTimeSoAnArrivalComesFirst", () => {
    const stream = [heraA, heraB, andoria, "qna:9f3c0d1e2a4b", "stq:ingest-steward:ingest-2"];
    const pass = new Pass();
    const visited: string[] = [];
    for (let turn = 0; turn < 3; turn += 1) {
      const id = next(stream, { pass });
      visited.push(id ?? "nil");
      if (id !== null) pass.skip(id);
    }
    expect(visited).toEqual([heraA, heraB, andoria]);

    // A blocking item arrives at the top while three are skipped: it comes next, ahead of the two not yet shown.
    const items = fixtureItems();
    items.set(stranger, { ...itemOf(items, heraA), id: stranger, tag: "0".repeat(16) });
    expect(next([stranger, ...stream], { items, pass })).toBe(stranger);
    pass.skip(stranger);
    expect(next([stranger, ...stream], { items, pass })).toBe("qna:9f3c0d1e2a4b");
  });

  it("nextPassesOverExactlyTheSkippedAndTheExcludedIds", () => {
    const order = [heraA, heraB, andoria, "qna:9f3c0d1e2a4b", "stq:nix-steward:nix-4"];
    expect(next(order)).toBe(heraA);
    expect(next(order, { pass: passOf({ skipping: [heraA] }) })).toBe(heraB);
    expect(next(order, { excluded: [heraA] })).toBe(heraB);
    expect(next(order, { pass: passOf({ skipping: [heraA, andoria] }), excluded: [heraB, "qna:9f3c0d1e2a4b"] })).toBe("stq:nix-steward:nix-4");
    // An id the order lacks changes nothing.
    expect(next(order, { pass: passOf({ skipping: [stranger] }), excluded: ["qna:eeeeeeeeeeee"] })).toBe(heraA);
  });

  it("nextPassesOverAnItemOnlyWhileItsHostIsUnreachable", () => {
    const order = [clioPoll, andoria, heraA];
    expect(next(order)).toBe(clioPoll);
    expect(next(order, { unreachable: ["clio"] })).toBe(andoria);
    expect(next(order, { unreachable: ["clio", "andoria-08"] })).toBe(heraA);
    expect(next(order, { unreachable: ["andoria-08"] })).toBe(clioPoll);
    expect(next(order, { unreachable: ["hera"] })).toBe(clioPoll);
    expect(next([heraA, clioPoll], { unreachable: ["hera"] })).toBe(clioPoll);
    expect(next(order, { unreachable: ["clio", "andoria-08", "hera"] })).toBeNull();
  });

  it("hostNamesAreComparedAsTheyStand", () => {
    const shouting = (): Map<string, Item> => changing(clioPoll, (one) => onHost(one, "Clio"));
    expect(next([clioPoll, heraA], { items: shouting(), unreachable: ["clio"] })).toBe(clioPoll);
    expect(next([clioPoll, heraA], { unreachable: ["Clio"] })).toBe(clioPoll);
    expect(next([clioPoll, heraA], { items: shouting(), unreachable: ["Clio"] })).toBe(heraA);
  });

  it("nextPassesOverAChatOnlyWhileTheAgentHoldsTheTurn", () => {
    expect(next([chatId, heraA], { items: agentHolds(chatId) })).toBe(heraA);
    expect(next([chatId, heraA])).toBe(chatId);
    // The turn is the chat's own, whatever the id: a page's chat is a chat too.
    expect(next([pageChat, heraA], { items: agentHolds(pageChat) })).toBe(heraA);
    expect(next([pageChat, heraA])).toBe(pageChat);
    // A turn this build does not know is never read as the agent's: the item shows as needing the pane (C0.2).
    expect(next([chatId, heraA], { items: changing(chatId, (one) => withTurn(one, "whoever")) })).toBe(chatId);
    // A poll or a notice has no turn to pass over: the notice after the held chat is the next.
    expect(next([chatId, clioNotice, heraA], { items: agentHolds(chatId) })).toBe(clioNotice);
  });

  it("nextKeepsWhatItCannotJudgeAndNeverHidesWhatItCannotAnswer", () => {
    // An id with no item: nothing known about it makes it unreachable or the agent's.
    expect(next([stranger, heraA], { items: new Map(), unreachable: ["clio"] })).toBe(stranger);
    // Values this build does not know: the item stays in the pass, to show as needing the pane (C0.2).
    const odd = changing(heraA, (one) => ({ ...one, kind: "newkind", state: "newstate", stream: "newrun" }));
    expect(hasUnknownValues(itemOf(odd, heraA))).toBe(true);
    expect(next([heraA, heraB], { items: odd })).toBe(heraA);
    // Membership is the order's: next reads neither the state nor the stream of what the order lists.
    const gone = changing(heraA, (one) => ({ ...one, state: "answered", stream: null }));
    expect(next([heraA, heraB], { items: gone })).toBe(heraA);
  });

  it("nextIsNilWhenEveryIdIsPassedOver", () => {
    expect(next([])).toBeNull();
    expect(next([heraA, heraB], { pass: passOf({ skipping: [heraA, heraB] }) })).toBeNull();
    expect(next([heraA, heraB], { excluded: [heraA, heraB] })).toBeNull();
    // One of each reason: skipped, sending or queued, on an unreachable host and held by the agent.
    expect(next([heraA, heraB, clioPoll, chatId], { items: agentHolds(chatId), pass: passOf({ skipping: [heraA] }), unreachable: ["clio"], excluded: [heraB] }))
      .toBeNull();
  });

  // previous and position

  it("previousIsTheIdJustBefore", () => {
    const order = [heraA, heraB, andoria];
    expect(advancePrevious(heraB, order)).toBe(heraA);
    expect(advancePrevious(andoria, order)).toBe(heraB);
    expect(advancePrevious(heraA, order)).toBeNull();
    expect(advancePrevious(stranger, order)).toBeNull();
    expect(advancePrevious(heraA, [heraA])).toBeNull();
    expect(advancePrevious(heraA, [])).toBeNull();
  });

  it("positionCountsFromOneAndShowsTheGatewaysTotal", () => {
    const order = [heraA, heraB, andoria];
    expect(position(heraA, order, 44)).toBe("1 of 44");
    expect(position(andoria, order, 44)).toBe("3 of 44");
    expect(position(andoria, order, 3)).toBe("3 of 3");
    expect(position(heraB, order, 1234)).toBe("2 of 1234");
    expect(position(stranger, order, 44)).toBeNull();
    expect(position(heraA, [], 0)).toBeNull();
  });
});

// This client's own, since J104 (the owner's word of 2026-12-02): the pass
// goes on from the item shown to the one that follows it in the list as it
// is shown, and after the last to the first that is left.
describe("the order a pass goes on in from an item", () => {
  it("whatStandsAfterTheItemComesFirstThenWhatStandsBeforeItAndTheItemItselfLast", () => {
    const places = ["a", "b", "c", "d", "e"];
    expect(onwardFrom("c", places, places)).toEqual(["d", "e", "a", "b", "c"]);
    expect(onwardFrom("e", places, places)).toEqual(["a", "b", "c", "d", "e"]);
    expect(onwardFrom("a", places, places)).toEqual(["b", "c", "d", "e", "a"]);
    // An item the order has no more, as one he has just answered, keeps its place for the going on.
    expect(onwardFrom("c", places, ["a", "b", "d", "e"])).toEqual(["d", "e", "a", "b"]);
    expect(onwardFrom("e", places, ["a", "b", "d"])).toEqual(["a", "b", "d"]);
    // With no item, and for one that has no place, the order as it is: from the top.
    expect([onwardFrom(null, places, ["b", "d"]), onwardFrom("x", places, ["b", "d"])]).toEqual([["b", "d"], ["b", "d"]]);
    // It gives a new list, and changes neither of those it is given.
    const order = ["a", "b"];
    expect(onwardFrom(null, places, order)).not.toBe(order);
    expect([places, order]).toEqual([["a", "b", "c", "d", "e"], ["a", "b"]]);
  });
});

// This client's own: a pass is an object here, where the Swift's is a value
// that is copied by assignment, so a copy is asked for by name.
describe("a pass's copy", () => {
  it("aCopyHoldsTheSameAndChangesApart", () => {
    const original = passOf({ skipping: [heraA] });
    const copy = original.copy();
    expect(copy).toEqual(original);
    copy.skip(heraB);
    expect(original.skipped).toEqual(new Set([heraA]));
    expect(copy.skipped).toEqual(new Set([heraA, heraB]));
    original.skip(clioNotice);
    expect(copy.skipped).toEqual(new Set([heraA, heraB]));
  });

  // J223 (2026-12-14): where every row left has been set aside, the pass starts again, and nothing is set aside any more.
  it("aPassThatStartsAgainHasSetNothingAsideAndItsCopyKeepsWhatItHeld", () => {
    const pass = passOf({ skipping: [heraA, heraB] });
    const copy = pass.copy();
    pass.startAgain();
    expect([pass.skipped, copy.skipped]).toEqual([new Set(), new Set([heraA, heraB])]);
    expect(pass).toEqual(new Pass());
    pass.skip(heraB);
    expect(pass.skipped).toEqual(new Set([heraB]));
  });
});
