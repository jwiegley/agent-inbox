// The stream's model (S5; J82): three sections by kind, each newest `since`
// first, what is a row of the Inbox and what is none (J123, J125), the
// numbers, counted from those rows since J126 where they were the
// gateway's, and the filter. Three groups of tests.
//
// Since J82 the stream is laid out by what an item is, the questions, the
// chats and the notices.
//
// The first is the plan's own cases, on items made by `mk`. The second and
// the third are StreamModelTests.swift and StreamModelContractTests.swift:
// the fixture stream is the sample stream-basic, each of its events read by
// decodeEvent as a sync serves it; a moment is a number of milliseconds; and
// what a test reads of the model is read off its one view. The last group
// is this client's own.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7" and the pill's arrow "\u2191".
import { beforeEach, describe, expect, it } from "vitest";
import { asksForWords } from "../../../src/core/item/replyText";
import * as L from "../../../src/core/lines";
import { ASK_KIND, filterKind, filterKindTag, filterLabel, filterMatches, NAMED_FIRST } from "../../../src/core/stream/filter";
import type { StreamFilter } from "../../../src/core/stream/filter";
import { NO_MARKS } from "../../../src/core/stream/local";
import type { LocalState, Run } from "../../../src/core/stream/local";
import { DEPARTURES_KEPT, FILTER_IDLE_MS, StreamModel, rowId } from "../../../src/core/stream/model";
import type { StreamRow, StreamView } from "../../../src/core/stream/model";
import { presentRow } from "../../../src/core/stream/row";
import { decodeEvent } from "../../../src/core/wire/events";
import { decodeHealth } from "../../../src/core/wire/health";
import type { Health } from "../../../src/core/wire/health";
import { decodeItem } from "../../../src/core/wire/item";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import type { JsonValue } from "../../../src/core/wire/json";
import { decodeCounts } from "../../../src/core/wire/sync";
import type { Counts } from "../../../src/core/wire/sync";
import { formatWireTime } from "../../../src/core/wire/time";
import { TestClock } from "../../support/clock";
import { T0 } from "../../support/keys";
import { fixture, readText, repoRoot } from "../../support/node";
import { itemEvent } from "../../support/pages";
import { listable } from "../../support/session";

// The sample stream-basic: the log's events, each naming the sample of its
// item, and the counts and the health every sync serves beside them.
const BASIC = parseJson(fixture("stream-basic")) as { events: { seq: number; item: string }[]; counts: JsonValue; health: JsonValue };

// The sample's items as a sync serves them, in the order of its events: each
// event's sample with the event's seq as its own and no context, read by
// decodeEvent (Fixtures.streamBasicItems).
function servedItems(): Item[] {
  return BASIC.events.map((entry) => {
    const event = decodeEvent(parseJson(JSON.stringify(itemEvent(entry.seq, entry.item, { context: null }))));
    if (event.payload.type !== "item") throw new Error("the sample " + entry.item + " did not read as an item");
    return event.payload.item;
  });
}

// The same eleven, each as a row of the Inbox (support/session.ts's `listable`: three of them are none as the sample
// serves them, since J123 and J125). The cases here that hold another rule than those two take the eleven so; the
// cases of the two rules take them as served.
function basicItems(): Item[] {
  return servedItems().map(listable);
}

// The sample's counts, as a gateway older than J82 sends them: with no number for a section.
function basicCounts(): Counts {
  return decodeCounts(BASIC.counts);
}

// The sample's counts as the gateway sends them since J82, with the three
// sections' numbers: seven questions, two chats, two notices.
function countsNow(): Counts {
  return { ...basicCounts(), questions: 7, chats: 2, notices: 2 };
}

function basicHealth(): Health {
  return decodeHealth(BASIC.health);
}

// The sample's health with these hosts in place of its own, read by the decoder like any other.
function healthWith(hosts: JsonValue[]): Health {
  return decodeHealth(parseJson(JSON.stringify({ ...(BASIC.health as { [key: string]: JsonValue }), hosts })));
}

// A device's marks: NO_MARKS with these in place of its own.
function marks(of: { sending?: string[]; queued?: string[]; notSent?: number }): LocalState {
  return {
    ...NO_MARKS,
    sending: new Set(of.sending ?? []),
    queued: new Set(of.queued ?? []),
    notSent: of.notSent ?? 0,
  };
}

// A model that has taken one update: the sample's items, its counts as sent since J82 and its health, but where others are given.
function modelOf(given: { items?: Item[]; counts?: Counts | null; health?: Health | null; local?: LocalState } = {}): StreamModel {
  const m = new StreamModel(() => T0);
  m.update(given.items ?? basicItems(), given.counts === undefined ? countsNow() : given.counts,
    given.health === undefined ? basicHealth() : given.health, given.local ?? NO_MARKS);
  return m;
}

// One more update, under the sample's health.
function update(m: StreamModel, items: Item[], given: { counts?: Counts; local?: LocalState } = {}): void {
  m.update(items, given.counts ?? countsNow(), basicHealth(), given.local ?? NO_MARKS);
}

function view(m: StreamModel): StreamView {
  return m.view.get();
}

// The Swift's `departed`: the rows shown when the last update came whose items left the stream in it.
function departed(m: StreamModel): ReadonlySet<string> {
  return m.departedSince(view(m).generation - 1);
}

// Each row as its item's id, `host:id,id` for a group, `notSent:n` for the outbox's row.
function rows(of: StreamRow[]): string[] {
  return of.map((row) => {
    switch (row.type) {
      case "item": return row.item.id;
      case "unreachable": return row.host + ":" + row.items.map((one) => one.id).join(",");
      case "notSent": return "notSent:" + row.count;
    }
  });
}

// The sample's item of that id.
function item(id: string): Item {
  const found = basicItems().find((one) => one.id === id);
  if (found === undefined) throw new Error("the sample stream-basic has no item " + id);
  return found;
}

// The sample's items with `change` made to the item `id`.
function changing(id: string, change: Partial<Item>): Item[] {
  return basicItems().map((one) => (one.id === id ? { ...one, ...change } : one));
}

// The sample's items without those of `ids`.
function without(...ids: string[]): Item[] {
  return basicItems().filter((one) => !ids.includes(one.id));
}

// A copy of the item `id` under `newId`, as a new arrival.
function arrival(id: string, newId: string, change: Partial<Item> = {}): Item {
  return { ...item(id), id: newId, tag: "0".repeat(16), ...change };
}

// A filter with these parts set and no other.
function f(parts: Partial<StreamFilter> = {}): StreamFilter {
  return { kinds: [], host: null, group: null, riskyOnly: false, ...parts };
}

// A session's own question that lists no option (CC-166; J236, CC-197): the sample's poll of hera's as a page of a
// call of its session's, with an empty list of options, asked last of all.
const ASKS: Item = { ...basicItems().find((one) => one.id === "qna:2b3b5c56de32")!, id: "page:" + "5".repeat(32), tag: "5".repeat(16), options: [], since: "2026-11-07T22:30:00.000Z" };

// The sample's questions, chats and notices on the hosts that are reached, each newest first.
const QUESTIONS = ["stq:nix-steward:nix-4", "stq:ingest-steward:ingest-2", "qna:9f3c0d1e2a4b", "qna:4a5b6c7d8e9f", "qna:7d0e4b1c9a2f", "qna:2b3b5c56de32"];
const CHATS = ["page:fedcba9876543210fedcba9876543210", "chat:48d63b54-1793914207"];
const NOTICES = ["page:0123456789abcdef0123456789abcdef"];

// The sample's rows in the stream's true order: the questions, the chats and the notices, each newest first with clio's item last.
const ORDER = [...QUESTIONS, "qna:c1c2c3c4c5c6", ...CHATS, ...NOTICES, "page:00112233445566778899aabbccddeeff"];

// A moment after every `since` of the sample: an arrival asked then stands first in its section.
const NEWEST = "2026-11-07T22:19:00.000Z";

// The view's title and its three headers, in the page's order.
function numbers(v: StreamView): string[] {
  return [v.title, v.headers.questions, v.headers.chats, v.headers.notices];
}

// Arrivals' ids, of the shapes C0.5 gives a page and a chat.
const NEW_PAGE = "page:0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a";
const NEW_CHAT = "chat:0b0b0b0b-1793914207";

describe("the stream's model: the plan's cases", () => {
  let clock: TestClock;
  let model: StreamModel;
  beforeEach(() => {
    clock = new TestClock();
    model = new StreamModel(clock.now);
  });

  const counts: Counts = { unread: 44, blocking: 12, rest: 32, badge: 9, check: 1, unreachable: { clio: 11 }, questions: 9, chats: 3, notices: 32 };
  const down = decodeHealth(parseJson(
    '{"hosts": [{"host": "clio", "reachable": false, "since": "2026-11-07T21:02:00.000Z", "open_items": 2, "blocking_items": 1}]}'));
  const ids = (of: StreamRow[]): string[] => of.map(rowId);

  // The sample c17-poll under the id of `n`, in that run, waiting since `minutesAgo` before T0, asked on that host, as an item of that kind.
  function mk(n: number, run: Run, minutesAgo: number, host: string, kind: string = "poll"): Item {
    const sample = decodeItem(parseJson(fixture("c17-poll")));
    return { ...sample, id: "qna:" + String(n).padStart(12, "0"), kind, stream: run, since: formatWireTime(T0 - minutesAgo * 60_000),
      asker: { ...sample.asker, host } };
  }

  // J82: the plan's twoRunsOldestFirstUnreachableLast, under the new rule. A
  // section is of a kind, whatever the run: the questions hold a blocking
  // one and one of the rest, the chats a blocking one, and a kind this build
  // does not know stands with the notices.
  it("threeSectionsNewestFirstUnreachableLast", () => {
    const a = mk(1, "blocking", 3, "hera"), b = mk(2, "rest", 9, "hera", "yesno"), c = mk(3, "blocking", 5, "clio");
    const d = mk(4, "rest", 60, "hera", "chat"), e = mk(5, "blocking", 30, "hera", "chat");
    const g = mk(6, "rest", 120, "clio", "notice"), h = mk(7, "rest", 1, "hera", "notice"), u = mk(8, "rest", 2, "hera", "digest");
    model.update([g, d, b, u, c, a, h, e], counts, down, { ...NO_MARKS, notSent: 3 });
    const v = model.view.get();
    expect(ids(v.sections.questions)).toEqual(["not-sent", a.id, b.id, "unreachable-questions-clio"]);
    expect(ids(v.sections.chats)).toEqual([e.id, d.id]);
    expect(ids(v.sections.notices)).toEqual([h.id, u.id, "unreachable-notices-clio"]);
    expect(model.orderedIds).toEqual([a.id, b.id, c.id, e.id, d.id, h.id, u.id, g.id]);
    // The rows', and never the gateway's counts' (J126, John's word of 2026-12-03: a badge of 1 stood over an empty list): the eight listed, an unreachable host's among them.
    expect([numbers(v), v.listed]).toEqual([["Inbox 8 \u00B7 2 on clio", "QUESTIONS 3", "CHATS 2", "NOTICES 3"], 8]);
  });

  // Two items asked at the same moment stand by their ids, in each section.
  it("aSectionsItemsOfOneMomentStandByTheirIds", () => {
    const a = mk(3, "rest", 5, "hera"), b = mk(1, "blocking", 5, "hera"), c = mk(2, "rest", 5, "hera"), d = mk(9, "rest", 5, "hera", "chat"), e = mk(4, "rest", 5, "hera", "chat");
    model.update([a, b, c, d, e], counts, null, NO_MARKS);
    expect(model.orderedIds).toEqual([b.id, c.id, a.id, e.id, d.id]);
  });

  it("filtersNeverHideSilently", async () => {
    model.update([mk(1, "blocking", 3, "hera"), mk(2, "blocking", 4, "andoria-08"), mk(3, "rest", 5, "hera")], counts, null, NO_MARKS);
    model.setFilter({ kinds: [], host: "andoria-08", group: null, riskyOnly: false });
    const v = model.view.get();
    expect(v.filterBar).toBe("Filtered: andoria-08 \u00B7 2 hidden (1 blocking) \u00B7 Clear");
    expect([numbers(v), v.listed]).toEqual([["Inbox 3", "QUESTIONS 3", "CHATS 0", "NOTICES 0"], 3]);   // the three listed: a filter changes no number
    await clock.advance(FILTER_IDLE_MS - 1); model.expireFilter(clock.now()); expect(model.view.get().filter).not.toBeNull();
    await clock.advance(1); model.expireFilter(clock.now()); expect(model.view.get().filter).toBeNull();
  });
});

describe("StreamModelTests.swift", () => {
  // Each row as the Swift's helper spells it: the item's id, `host:["id", "id"]` for a group, `notSent:n` for the outbox's row.
  function ids(of: StreamRow[]): string[] {
    return of.map((row) => {
      switch (row.type) {
        case "item": return row.item.id;
        case "unreachable": return row.host + ":[" + row.items.map((one) => '"' + one.id + '"').join(", ") + "]";
        case "notSent": return "notSent:" + row.count;
      }
    });
  }

  // The Swift's twoRunsOldestFirstUnreachableLast, under J82's rule.
  it("threeSectionsNewestFirstUnreachableLast", () => {
    const v = view(modelOf());
    expect(ids(v.sections.questions)).toEqual([...QUESTIONS, 'clio:["qna:c1c2c3c4c5c6"]']);
    expect(ids(v.sections.chats)).toEqual(CHATS);
    expect(ids(v.sections.notices)).toEqual([...NOTICES, 'clio:["page:00112233445566778899aabbccddeeff"]']);
    expect(numbers(v)).toEqual(["Inbox 11 \u00B7 2 on clio", "QUESTIONS 7", "CHATS 2", "NOTICES 2"]);
  });

  it("localMarks", () => {
    const m = modelOf({ local: marks({ sending: ["qna:2b3b5c56de32"], queued: ["qna:4a5b6c7d8e9f"], notSent: 2 }) });
    expect(ids(view(m).sections.questions)[0]).toBe("notSent:2");
    expect(m.orderedIds).not.toContain("qna:2b3b5c56de32");
    expect(m.orderedIds).toContain("qna:4a5b6c7d8e9f");
  });

  it("filtersNeverHideSilently", () => {
    const m = modelOf();
    m.setFilter(f({ host: "andoria-08" }));
    expect(m.orderedIds).toEqual(["qna:9f3c0d1e2a4b", "qna:4a5b6c7d8e9f"]);
    expect(view(m).filterBar).toBe("Filtered: andoria-08 \u00B7 9 hidden (5 blocking) \u00B7 Clear");
    expect(view(m).title).toBe("Inbox 11 \u00B7 2 on clio");
    m.touched(T0);
    m.expireFilter(T0 + 599_000);
    expect(view(m).filter).not.toBeNull();
    m.expireFilter(T0 + 600_000);
    expect(view(m).filter).toBeNull();
  });

});

describe("StreamModelContractTests.swift", () => {
  // The fixture

  // The Swift asks its FakeGateway for a sync and compares what it served
  // with the fixture. Here the sample's events are read by decodeEvent, as a
  // page's are, and handed to the model with the sample's counts and health:
  // twelve items, each with its event's seq and no context, and the rows the
  // Swift's stream shows of them.
  it("theFixtureIsWhatTheFakeGatewaySyncs", () => {
    const items = basicItems();
    expect(items).toHaveLength(12);
    expect(basicCounts()).toEqual({ unread: 11, blocking: 7, rest: 4, badge: 6, check: 0, unreachable: { clio: 2 } });
    // The file keeps its own seq and context; the snapshot carries its event's seq and no context (C1.1, C2.1).
    const file = decodeItem(parseJson(fixture("c17-poll")));
    expect([file.seq, file.context !== null]).toEqual([1042, true]);
    const first = items[0];
    expect([first?.id, first?.seq, first?.context, first?.context_format]).toEqual([file.id, 1001, null, file.context_format]);
    expect(items.map((one) => one.seq)).toEqual([1001, 1002, 1003, 1004, 1005, 1006, 1007, 1008, 1009, 1010, 1011, 1012]);
    const m = new StreamModel(() => T0);
    m.update(items, countsNow(), basicHealth(), NO_MARKS);
    expect(rows(view(m).sections.questions)).toEqual([...QUESTIONS, "clio:qna:c1c2c3c4c5c6"]);
    expect(rows(view(m).sections.chats)).toEqual(CHATS);
    expect(rows(view(m).sections.notices)).toEqual([...NOTICES, "clio:page:00112233445566778899aabbccddeeff"]);
    expect(m.orderedIds).toEqual(ORDER);                                // eleven: the answered item is in no run
    expect(numbers(view(m))).toEqual(["Inbox 11 \u00B7 2 on clio", "QUESTIONS 7", "CHATS 2", "NOTICES 2"]);
  });

  // Order and groups

  // The Swift's runsSortBySinceThenIdWhateverTheOrderTheyCameIn, under J82's rule: the newest first, and a tie by id.
  it("sectionsSortNewestFirstThenByIdWhateverTheOrderTheyCameIn", () => {
    const tie = "2026-11-07T22:14:00.000Z";  // qna:2b3b5c56de32 now ties with qna:9f3c0d1e2a4b
    for (const items of [changing("qna:2b3b5c56de32", { since: tie }), changing("qna:2b3b5c56de32", { since: tie }).reverse()]) {
      const m = modelOf({ items });
      expect(rows(view(m).sections.questions)).toEqual(["stq:nix-steward:nix-4", "stq:ingest-steward:ingest-2", "qna:2b3b5c56de32", "qna:9f3c0d1e2a4b",
        "qna:4a5b6c7d8e9f", "qna:7d0e4b1c9a2f", "clio:qna:c1c2c3c4c5c6"]);
      expect(rows(view(m).sections.chats)).toEqual(CHATS);
      expect(rows(view(m).sections.notices)).toEqual([...NOTICES, "clio:page:00112233445566778899aabbccddeeff"]);
    }
  });

  it("unreachableHostsGatherByNameWithTheirOwnSince", () => {
    const clioSince = "2026-11-07T21:02:00.000Z", andoriaSince = "2026-11-07T22:15:00.000Z";
    const health = healthWith([
      { host: "clio", reachable: false, since: clioSince, open_items: 2, blocking_items: 1 },
      { host: "andoria-08", reachable: false, since: andoriaSince, open_items: 2, blocking_items: 2 },
      { host: "hera", reachable: true, since: null, open_items: 8, blocking_items: 4 },
    ]);
    const m = modelOf({ health });
    expect(rows(view(m).sections.questions)).toEqual(["stq:nix-steward:nix-4", "stq:ingest-steward:ingest-2", "qna:7d0e4b1c9a2f", "qna:2b3b5c56de32",
      "andoria-08:qna:9f3c0d1e2a4b,qna:4a5b6c7d8e9f", "clio:qna:c1c2c3c4c5c6"]);
    const sinces = view(m).sections.questions.flatMap((row) => (row.type === "unreachable" ? [row.host + " " + (row.since ?? "nil")] : []));
    expect(sinces).toEqual(["andoria-08 " + andoriaSince, "clio " + clioSince]);
    expect(rows(view(m).sections.chats)).toEqual(CHATS);
    expect(rows(view(m).sections.notices)).toEqual([...NOTICES, "clio:page:00112233445566778899aabbccddeeff"]);
    expect(m.orderedIds).toEqual(["stq:nix-steward:nix-4", "stq:ingest-steward:ingest-2", "qna:7d0e4b1c9a2f", "qna:2b3b5c56de32",
      "qna:9f3c0d1e2a4b", "qna:4a5b6c7d8e9f", "qna:c1c2c3c4c5c6", ...CHATS, ...NOTICES, "page:00112233445566778899aabbccddeeff"]);
  });

  it("withoutHealthNoHostIsUnreachable", () => {
    const m = modelOf({ health: null });
    expect(rows(view(m).sections.questions)).toEqual([...QUESTIONS, "qna:c1c2c3c4c5c6"]);
    expect(rows(view(m).sections.chats)).toEqual(CHATS);
    expect(rows(view(m).sections.notices)).toEqual(["page:00112233445566778899aabbccddeeff", "page:0123456789abcdef0123456789abcdef"]);
    const health = healthWith([{ host: "clio", reachable: true, since: "2026-11-07T21:02:00.000Z", open_items: 2, blocking_items: 1 }]);
    expect(view(modelOf({ health })).sections).toEqual(view(m).sections);
  });

  // The Swift's anItemInARunThisBuildDoesNotKnowShowsInTheRest, under J82's
  // rule. The page is laid out by kind, so an item in a run this build does
  // not know shows in its kind's section like any other, and is counted with
  // the rest, never as blocking; and an item of a kind this build does not
  // know stands with the notices, so that neither is ever hidden (C0.2).
  it("anItemInARunOrOfAKindThisBuildDoesNotKnowStillShows", () => {
    const later = arrival("qna:2b3b5c56de32", "qna:0b0b0b0b0b0b", { stream: "later", since: "2026-11-07T21:40:00.000Z" });
    const digest = arrival("chat:48d63b54-1793914207", NEW_PAGE, { kind: "digest", since: "2026-11-07T21:00:00.000Z" });
    const m = modelOf({ items: [...changing("qna:4a5b6c7d8e9f", { stream: null }), later, digest] });
    expect(rows(view(m).sections.questions)).toEqual(["stq:nix-steward:nix-4", "stq:ingest-steward:ingest-2", "qna:9f3c0d1e2a4b", "qna:7d0e4b1c9a2f",
      "qna:2b3b5c56de32", "qna:0b0b0b0b0b0b", "clio:qna:c1c2c3c4c5c6"]);
    expect(rows(view(m).sections.chats)).toEqual(CHATS);
    expect(rows(view(m).sections.notices)).toEqual([NEW_PAGE, ...NOTICES, "clio:page:00112233445566778899aabbccddeeff"]);
    expect(m.orderedIds).not.toContain("qna:4a5b6c7d8e9f");
    expect(m.orderedIds).not.toContain("qna:e1e2e3e4e5e6");
  });

  // The Swift's notSentHeadsEachRunThatHasAnyAndIsNoItem, under J82's rule:
  // the answers not sent are answers to questions, and one row over those of
  // both runs heads the questions.
  it("notSentHeadsTheQuestionsAsOneRowAndIsNoItem", () => {
    const m = modelOf({ local: marks({ notSent: 4 }) });
    expect([rows(view(m).sections.questions)[0], rows(view(m).sections.chats)[0], rows(view(m).sections.notices)[0]])
      .toEqual(["notSent:4", "page:fedcba9876543210fedcba9876543210", "page:0123456789abcdef0123456789abcdef"]);
    expect(m.orderedIds).toEqual(modelOf().orderedIds);
    m.setFilter(f({ host: "andoria-08" }));
    expect(rows(view(m).sections.questions)).toEqual(["notSent:4", "qna:9f3c0d1e2a4b", "qna:4a5b6c7d8e9f"]);
    expect([view(m).sections.chats, view(m).sections.notices]).toEqual([[], []]);
    expect(view(m).filterBar).toBe("Filtered: andoria-08 \u00B7 9 hidden (5 blocking) \u00B7 Clear");
    // With none there is no row; the row heads the questions though no question is left.
    expect(rows(view(modelOf({ local: marks({ notSent: 3 }) })).sections.questions)[0]).toBe("notSent:3");
    expect(rows(view(modelOf({ local: marks({}) })).sections.questions)[0]).toBe("stq:nix-steward:nix-4");
    const none = modelOf({ items: basicItems().filter((one) => one.kind === "chat"), local: marks({ notSent: 2 }) });
    expect([rows(view(none).sections.questions), rows(view(none).sections.chats)]).toEqual([["notSent:2"], CHATS]);
  });

  // The Swift's rowIdsAreUniqueAcrossBothRuns, under J82's rule.
  it("rowIdsAreUniqueAcrossTheSections", () => {
    const m = modelOf({ local: marks({ notSent: 3 }) });
    const questions = view(m).sections.questions.map(rowId), chats = view(m).sections.chats.map(rowId), notices = view(m).sections.notices.map(rowId);
    expect(new Set([...questions, ...chats, ...notices]).size).toBe(questions.length + chats.length + notices.length);
    expect(questions.slice(0, 2)).toEqual(["not-sent", "stq:nix-steward:nix-4"]);
    expect(questions.at(-1)).toBe("unreachable-questions-clio");
    expect([chats, notices.at(-1)]).toEqual([CHATS, "unreachable-notices-clio"]);
  });

  // Numbers

  // The Swift's name, and until J126 the web's rule (C2.6). John's word of 2026-12-03, with a badge of 1 over an empty
  // list: "If the inbox is empty, there should be no content on the right and no badge." Every number shown is now
  // counted from the items the Inbox lists, whatever the gateway's counts say: the title, each section's header and
  // `listed`, which the badge and the page's title take. The gateway's counts still say one thing, that hera has
  // spoken: before its first word no number is shown. The title names each unreachable host as before, with the
  // number of the items gathered in that host's groups in the list, and no longer with the gateway's number for it:
  // the gateway says 11 on clio and 3 on ares here, and the list holds two of clio's and none of ares's.
  it("everyNumberShownIsTheGatewaysCounts", () => {
    const counts: Counts = { unread: 44, blocking: 12, rest: 32, badge: 9, check: 1, unreachable: { clio: 11, ares: 3 }, questions: 13, chats: 21, notices: 10 };
    // Ten are listed: the eleven less the one this device's own answer is out for, which leaves at the press (J100).
    const m = modelOf({ counts, local: marks({ sending: ["qna:2b3b5c56de32"] }) });
    expect([numbers(view(m)), view(m).listed]).toEqual([["Inbox 10 \u00B7 2 on clio", "QUESTIONS 6", "CHATS 2", "NOTICES 2"], 10]);
    // And less each whose answer waits in the outbox, hera out of reach: the list draws no row of one (J100), so no number counts it. The browser
    // run of 2026-12-03 read `Inbox 1` and a badge of 1 over a list that said `Nothing waiting`, with the last question answered offline.
    const waits = modelOf({ counts, local: marks({ sending: ["qna:2b3b5c56de32"], queued: ["qna:4a5b6c7d8e9f"] }) });
    expect([numbers(view(waits)), view(waits).listed, waits.orderedIds.includes("qna:4a5b6c7d8e9f")]).toEqual([["Inbox 9 \u00B7 2 on clio", "QUESTIONS 5", "CHATS 2", "NOTICES 2"], 9, true]);
    const one = modelOf({ items: [decodeItem(parseJson(fixture("c17-poll")))], counts, local: marks({ queued: ["qna:2b3b5c56de32"] }) });
    expect([view(one).title, view(one).listed]).toEqual(["Inbox", 0]);
    // The bar's numbers are the rows the filter hides, of the 10 shown without it; a filter changes no number of the list's.
    m.setFilter(f({ host: "andoria-08" }));
    expect(view(m).filterBar).toBe("Filtered: andoria-08 \u00B7 8 hidden (4 blocking) \u00B7 Clear");
    expect([numbers(view(m)), view(m).listed]).toEqual([["Inbox 10 \u00B7 2 on clio", "QUESTIONS 6", "CHATS 2", "NOTICES 2"], 10]);
    // What the list shows under the filter is counted apart (`showing`), for the page to know that the list beside the pane shows nothing: the
    // ten less the eight the filter hides; all ten with no filter; none under a filter that hides every row; and no number before hera's first word.
    expect(view(m).showing).toBe(2);
    m.setFilter(null);
    expect([view(m).listed, view(m).showing]).toEqual([10, 10]);
    m.setFilter(f({ host: "no-such-host" }));
    expect([view(m).listed, view(m).showing, m.orderedIds]).toEqual([10, 0, []]);
    expect(view(modelOf({ counts: null })).showing).toBeNull();
    m.setFilter(f({ host: "andoria-08" }));
    expect(view(modelOf({ counts: { unread: 3, blocking: 1, rest: 2, badge: 1, check: 0, unreachable: {} } })).title).toBe("Inbox 11 \u00B7 2 on clio");
    // A host is named by the rows, so by the health that gathers them: with every host in reach none is, whatever the gateway's counts say; and two
    // hosts out of reach are named in code unit order, each with its own rows, an item being sent not among them.
    expect(view(modelOf({ counts, health: null })).title).toBe("Inbox 11");
    const both = decodeHealth(parseJson('{"hosts": [{"host": "clio", "reachable": false, "since": null, "open_items": 9, "blocking_items": 9},'
      + ' {"host": "andoria-08", "reachable": false, "since": null, "open_items": 9, "blocking_items": 9}]}'));
    expect(view(modelOf({ counts, health: both })).title).toBe("Inbox 11 \u00B7 2 on andoria-08 \u00B7 2 on clio");
    expect(view(modelOf({ counts, health: both, local: marks({ sending: ["qna:c1c2c3c4c5c6"] }) })).title).toBe("Inbox 10 \u00B7 2 on andoria-08 \u00B7 1 on clio");
    // An empty list is 0 rows, and is no null: the badge and the page's title then show no number (ui/App.tsx), and
    // the heading says its word alone, with no zero (John's choice of 2026-12-03, J133).
    expect([numbers(view(modelOf({ items: [], counts }))), view(modelOf({ items: [], counts })).listed]).toEqual([["Inbox", "QUESTIONS 0", "CHATS 0", "NOTICES 0"], 0]);
    const unsynced = modelOf({ counts: null });
    expect([numbers(view(unsynced)), view(unsynced).listed]).toEqual([["Inbox", "QUESTIONS", "CHATS", "NOTICES"], null]);
    expect(unsynced.orderedIds).toHaveLength(11);
  });

  // John's words of 2026-12-03, on the sample as hera serves it. J123: "I should never see entries in the inbox that
  // I cannot interact with, unless they are critical notices." An item hera marks `needs_pane` is no row, a question
  // or a chat; a notice is a row whatever it is marked. J125: "99% of the time, messages from stewards or conductors
  // are just uninteresting. I care about interacting with sessions." And an hour on, after a conductor's chat was
  // listed all the same: "Just omit all conductor and steward messages altogether." So nothing whose asker is a
  // steward or a conductor is a row, a question of theirs too, which the morning's rule had kept. Six of the
  // sample's eleven are rows, and every number counts those six.
  it("anItemThatNeedsItsTerminalAndWhatAStewardOrAConductorAsksOrSaysAreNoRows", () => {
    const NEEDS_PANE = ["qna:9f3c0d1e2a4b", "page:fedcba9876543210fedcba9876543210"];
    const THEIRS = ["stq:nix-steward:nix-4", "stq:ingest-steward:ingest-2", "page:0123456789abcdef0123456789abcdef"];
    const served = servedItems(), of = (id: string): Item => served.find((one) => one.id === id) ?? item(id);
    expect(served.filter((one) => one.marks.needs_pane !== null).map((one) => one.id).sort()).toEqual([...NEEDS_PANE].sort());
    expect(served.filter((one) => one.asker.steward !== null || one.asker.conductor !== null).map((one) => one.id).sort()).toEqual([...THEIRS].sort());
    expect(THEIRS.map((id) => [of(id).kind, of(id).asker.steward, of(id).asker.conductor]))
      .toEqual([["poll", "nix-steward", "nix-steward"], ["poll", "ingest-steward", "ingest-steward"], ["notice", null, "director"]]);
    const m = modelOf({ items: served });
    expect(m.orderedIds).toEqual(ORDER.filter((id) => !NEEDS_PANE.includes(id) && !THEIRS.includes(id)));
    expect([numbers(view(m)), view(m).listed]).toEqual([["Inbox 6 \u00B7 2 on clio", "QUESTIONS 4", "CHATS 1", "NOTICES 1"], 6]);
    // One item more at a time, beside the sample's eleven as rows: which is listed.
    const lists = (one: Item): boolean => modelOf({ items: [...basicItems(), one] }).orderedIds.includes(one.id);
    const session = item("chat:48d63b54-1793914207").asker, pane = { ...item("qna:2b3b5c56de32").marks, needs_pane: "Answer at the terminal" };
    // J123: a question and a chat that need the terminal are none; a notice that does is one.
    expect([lists(arrival("qna:2b3b5c56de32", "qna:0c0c0c0c0c0c")), lists(arrival("qna:2b3b5c56de32", "qna:0c0c0c0c0c0c", { marks: pane }))]).toEqual([true, false]);
    expect([lists(arrival("chat:48d63b54-1793914207", NEW_CHAT)), lists(arrival("chat:48d63b54-1793914207", NEW_CHAT, { marks: pane }))]).toEqual([true, false]);
    expect(lists(arrival("page:0123456789abcdef0123456789abcdef", NEW_PAGE, { marks: pane }))).toBe(true);
    // A chat's line, a notice and a question that a steward or a conductor says or asks are none; the same from a session are.
    for (const asker of [{ ...session, steward: "nix-steward" }, { ...session, conductor: "director" }, { ...session, steward: "nix-steward", conductor: "nix-steward" }])
      expect([lists(arrival("chat:48d63b54-1793914207", NEW_CHAT, { asker })), lists(arrival("page:0123456789abcdef0123456789abcdef", NEW_PAGE, { asker })),
        lists(arrival("qna:2b3b5c56de32", "qna:0c0c0c0c0c0c", { asker }))], JSON.stringify(asker)).toEqual([false, false, false]);
    expect([session.steward, session.conductor, lists(arrival("page:0123456789abcdef0123456789abcdef", NEW_PAGE, { asker: session }))]).toEqual([null, null, true]);
    // The asker alone decides, and never the item's `source`: "conductor" is the wire's name for the gateway's direct
    // route, which every ordinary session's chat and prose question carries. c93a801b read it as the conductor's own
    // and for 21 minutes no session's chat was a row (d839fdae).
    const direct = arrival("chat:48d63b54-1793914207", NEW_CHAT, { source: "conductor", asker: session });
    expect([direct.source, lists(direct), lists({ ...direct, id: "chat:0d0d0d0d-1793914299", source: "steward" })]).toEqual(["conductor", true, true]);
    // A steward's question as the sample serves it is none, with the mark that it needs its terminal or without.
    const theirs = of("stq:nix-steward:nix-4");
    expect([lists({ ...theirs, id: "stq:nix-steward:nix-9" }), lists({ ...theirs, id: "stq:nix-steward:nix-9", marks: pane })]).toEqual([false, false]);
  });

  // John's word of 2026-12-08 (J189), of two sessions that stood asking him for words of his own while the Inbox
  // showed neither: "I'd like to see those too, even though they are not poll questions, since they are questions
  // that must be answered in order to progress the goal." A session's own question that takes only a typed answer is
  // marked by hera as one for its terminal, by one fixed line (the gateway's `vocab.TYPED_ANSWER`); an item whose
  // mark is exactly that line is a row, and is counted in every number; an item marked with any other reason for its
  // terminal is none, as J123 has it, a line that only resembles hera's among them; a steward's or a conductor's is
  // none, whatever its mark; and a notice is a row whatever its mark, as before.
  // CC-170: while a session stands in a question, hera marks its chat `A question is open in the session: answer it first`, and takes the
  // mark off when the question is answered. A chat so marked is the row it was, with the words it had: the mark comes and goes by no act of
  // his, and a row that left and came back with each question would move the list twice (J117). A chat with any other mark is none, as before,
  // and a question with this line is none either: the line is a chat's.
  it("aChatMarkedWhileItsSessionStandsInAQuestionStaysTheRowItWas", () => {
    const QUESTION = "A question is open in the session: answer it first";
    // The line is hera's own, read from her vocabulary: since 566c8308 it is there as the line of the refusal that a write to such a chat meets,
    // and the mark is that line without its period.
    const vocabulary = readText(repoRoot + "/gateway/agent_inbox/vocab.py");
    expect(vocabulary).toContain('    "chat_under_question": (422, "' + QUESTION + '."),\n');
    expect(vocabulary).toContain('\nCHAT_UNDER_QUESTION = REFUSALS["chat_under_question"][1].removesuffix(".")\n');
    expect(readText("src/core/chat/underQuestion.ts")).toContain('export const CHAT_UNDER_QUESTION = "' + QUESTION + '";');
    const chat = basicItems().find((one) => one.kind === "chat" && one.asker.steward === null && one.asker.conductor === null);
    if (chat === undefined) throw new Error("the sample stream holds no session's chat");
    const marked = (reason: string | null): Item => ({ ...chat, marks: { ...chat.marks, needs_pane: reason } });
    const lists = (one: Item): boolean => modelOf({ items: [...basicItems().filter((other) => other.id !== one.id), one] }).orderedIds.includes(one.id);
    expect([lists(marked(null)), lists(marked(QUESTION)), lists(marked("Answer at the terminal")), lists(marked(QUESTION + "."))]).toEqual([true, true, false, false]);
    const poll = item("qna:2b3b5c56de32");
    expect(lists({ ...poll, marks: { ...poll.marks, needs_pane: QUESTION } })).toBe(false);
    // And it reads as it read: no mark for a terminal is put on its row.
    const drawn = (one: Item): unknown => presentRow(one, NO_MARKS, T0, "UTC").marks;
    expect([drawn(marked(QUESTION)), drawn(marked(null)), drawn(marked("Answer at the terminal"))]).toEqual([drawn(marked(null)), drawn(marked(null)), [...(drawn(marked(null)) as unknown[]), { kind: "needsPane" }]]);
  });

  // John, 2026-12-09 (J198): "I just want to be able to very quickly just click on items and resume them or send that question". A press
  // on a link of the fleet's summary writes into its session's chat, and a chat row at the press would end the empty Inbox the summary stands
  // under (seen in a browser on the first form). The message parks its chat as hera takes it (CC-180), so she lists none; and while the
  // press's calls are out the list makes no row of that session's chat, whatever frame of it comes before her answer. Once she has answered
  // the chat is a row wherever she lists it: at its session's reply, and at a delivery that did not reach the session.
  it("aChatThatAPressOfTheFleetsSummaryIsWritingIntoIsNoRowWhileThePresssCallsAreOut", () => {
    const chat = basicItems().find((one) => one.kind === "chat" && one.chat !== null && one.asker.steward === null && one.asker.conductor === null);
    if (chat === undefined || chat.chat === null) throw new Error("the sample stream holds no session's chat");
    const info = chat.chat, others = basicItems().filter((other) => other.id !== chat.id);
    const pressing = (...sessions: string[]): LocalState => ({ ...NO_MARKS, quiet: new Set(sessions) });
    const lists = (one: Item, local: LocalState): boolean => modelOf({ items: [...others, one], local }).orderedIds.includes(one.id);
    expect(NO_MARKS.quiet.size).toBe(0);
    expect(lists(chat, NO_MARKS)).toBe(true);
    // While a press on its session is out: no row, whoever's turn it says it is and whatever its agent last said.
    expect(lists(chat, pressing(info.session_id))).toBe(false);
    for (const turn of ["agent", "john"]) expect(lists({ ...chat, chat: { ...info, turn, last_agent_at: "2026-11-07T22:30:00.000Z" } }, pressing(info.session_id)), turn).toBe(false);
    // Once the press's calls are answered the list knows nothing of it: the chat hera brings back is a row, with its agent's reply or with his
    // own line that did not go, which says nothing new of its agent.
    expect(lists({ ...chat, chat: { ...info, parked: false, turn: "john" } }, pressing())).toBe(true);
    // A press on another session's line takes no row of this one's; and this session's question is a row as before.
    expect(lists(chat, pressing("0f0e0d0c-1793000000"))).toBe(true);
    const poll = item("qna:2b3b5c56de32");
    expect(modelOf({ local: pressing(poll.asker.session_id ?? "") }).orderedIds).toContain(poll.id);
    // No row, so no number counts it and the keys pass it by; it is in the stream still, where a chat's screen finds it.
    const quiet = modelOf({ items: [...others, chat], local: pressing(info.session_id) });
    expect([quiet.unfiltered.map((one) => one.id).includes(chat.id), quiet.unlisted.map((one) => one.id).includes(chat.id)]).toEqual([false, true]);
  });

  it("aSessionsQuestionThatTakesOnlyATypedAnswerIsARowAndNoOtherThatNeedsItsTerminalIs", () => {
    const TYPED = "A typed answer: answer at the terminal";
    // The line is hera's own, read from her vocabulary: the page compares the mark with it whole.
    expect(readText(repoRoot + "/gateway/agent_inbox/vocab.py")).toContain('\nTYPED_ANSWER = "' + TYPED + '"\n');
    expect(readText("src/core/stream/model.ts")).toContain('const TYPED_ANSWER = "' + TYPED + '";');
    const lists = (one: Item): boolean => modelOf({ items: [...basicItems(), one] }).orderedIds.includes(one.id);
    const plain = item("qna:2b3b5c56de32"), marked = (reason: string | null): Item["marks"] => ({ ...plain.marks, needs_pane: reason });
    const asked = (reason: string | null, change: Partial<Item> = {}): Item => arrival("qna:2b3b5c56de32", "qna:0c0c0c0c0c0c", { marks: marked(reason), ...change });
    // As hera shapes such a question: no option, and neither a Reply nor a Chat, each for the same line.
    const off = { enabled: false, via: null, reason: TYPED };
    const typed = asked(TYPED, { options: [], escapes: { ...plain.escapes, reply: off, chat: off } });
    expect([plain.kind, plain.asker.steward, plain.asker.conductor, lists(asked(null)), lists(typed), lists(asked(TYPED))]).toEqual(["poll", null, null, true, true, true]);
    // Every other reason for its terminal keeps a question out: hera's other lines, and a line that is not hers to the letter.
    for (const reason of ["Answer at the terminal", "Answer at the terminal: ares-pipeline on hera", "Several questions: answer at the terminal", "Labels differ: answer at the terminal.",
      "Answers are switched off on hera. Answer at the terminal: ares-pipeline on hera", TYPED + ".", TYPED.toLowerCase(), " " + TYPED, TYPED + " ", "A typed answer", ""])
      expect(lists(asked(reason)), JSON.stringify(reason)).toBe(false);
    // What a steward or a conductor asks is none, with hera's line for a typed answer as with any mark or none.
    const session = plain.asker;
    for (const asker of [{ ...session, steward: "nix-steward" }, { ...session, conductor: "director" }, { ...session, steward: "nix-steward", conductor: "nix-steward" }])
      expect([lists(asked(TYPED, { asker })), lists(asked(null, { asker })), lists(asked("Answer at the terminal", { asker }))], JSON.stringify(asker)).toEqual([false, false, false]);
    // A notice is a row whatever its mark, as before.
    const notice = item("page:0123456789abcdef0123456789abcdef");
    for (const reason of [null, TYPED, "Answer at the terminal"])
      expect(lists(arrival(notice.id, NEW_PAGE, { asker: session, marks: { ...notice.marks, needs_pane: reason } })), JSON.stringify(reason)).toBe(true);
    // The row stands in the questions' section, newest first as any, and every number counts it; the item that needs its terminal for another reason is in none.
    const counted = (one: Item): string[] => numbers(view(modelOf({ items: [...basicItems(), one] })));
    const without = numbers(view(modelOf()));
    expect(without).toEqual(["Inbox 11 \u00B7 2 on clio", "QUESTIONS 7", "CHATS 2", "NOTICES 2"]);
    expect([counted(typed), counted(asked("Answer at the terminal"))]).toEqual([["Inbox 12 \u00B7 2 on clio", "QUESTIONS 8", "CHATS 2", "NOTICES 2"], without]);
    const m = modelOf({ items: [...basicItems(), typed] });
    expect(view(m).sections.questions.flatMap((row) => (row.type === "item" ? [row.item.id] : []))).toContain(typed.id);
    // And it leaves the list when hera's mark becomes another, or when hera takes it out of the stream.
    update(m, [...basicItems(), asked("Answer at the terminal", { options: [] })]);
    expect(m.orderedIds).not.toContain(typed.id);
    update(m, [...basicItems(), typed]);
    expect(m.orderedIds).toContain(typed.id);
    update(m, basicItems());
    expect(m.orderedIds).not.toContain(typed.id);
  });

  // J82 had a header read its words alone where the gateway sent its section no number, an older gateway's counts
  // and those a device kept from one, since no row was counted in a number's place. Since J126 every header counts
  // its own rows, so what the gateway sends for a section, a number, none or a 0, changes no header: the test keeps
  // its name, and holds that.
  it("aGatewayThatSendsNoSectionCountsLeavesTheHeadersTheirWordsAlone", () => {
    const counted = ["Inbox 11 \u00B7 2 on clio", "QUESTIONS 7", "CHATS 2", "NOTICES 2"];
    const older = modelOf({ counts: basicCounts() });
    expect(numbers(view(older))).toEqual(counted);
    expect([older.orderedIds, view(older).sections]).toEqual([ORDER, view(modelOf()).sections]);
    expect(numbers(view(modelOf({ counts: { ...basicCounts(), chats: 9 } })))).toEqual(counted);
    expect(numbers(view(modelOf({ counts: { ...basicCounts(), questions: 0, chats: 0, notices: 0 } })))).toEqual(counted);
    update(older, basicItems());
    expect(numbers(view(older))).toEqual(counted);
  });

  // Filters

  it("eachPartOfAFilterNarrows", () => {
    const shown = (filter: StreamFilter): string[] => {
      const m = modelOf();
      m.setFilter(filter);
      return m.orderedIds;
    };
    expect(shown(f({ kinds: ["notice"] }))).toEqual(["page:0123456789abcdef0123456789abcdef", "page:00112233445566778899aabbccddeeff"]);
    expect(shown(f({ kinds: ["yesno", "chat"] }))).toEqual(["qna:9f3c0d1e2a4b", "qna:4a5b6c7d8e9f", ...CHATS]);
    expect(shown(f({ group: "conductor" }))).toEqual(["stq:nix-steward:nix-4", "stq:ingest-steward:ingest-2",
      "page:0123456789abcdef0123456789abcdef"]);
    expect(shown(f({ riskyOnly: true }))).toEqual(["qna:9f3c0d1e2a4b", "qna:4a5b6c7d8e9f", "qna:7d0e4b1c9a2f"]);
    expect(shown(f({ kinds: ["poll"], host: "hera", group: "conductor" }))).toEqual(["stq:nix-steward:nix-4", "stq:ingest-steward:ingest-2"]);
    expect(shown(f())).toEqual(modelOf().orderedIds);
  });

  it("riskyOnlyKeepsEveryLevelButRoutine", () => {
    const routine = item("qna:2b3b5c56de32"), guarded = item("qna:7d0e4b1c9a2f"), risky = item("qna:4a5b6c7d8e9f");
    const unknown: Item = { ...routine, risk: { ...routine.risk, level: "severe" } };
    const filter = f({ riskyOnly: true });
    expect([unknown, guarded, risky, routine].map((one) => filterMatches(filter, one))).toEqual([true, true, true, false]);
  });

  it("theLabelNamesEveryPartInOrder", () => {
    const all: StreamFilter = { kinds: ["notice", "digest", "chat", "poll", "yesno"], host: "hera", group: "conductor", riskyOnly: true };
    expect(filterLabel(all)).toBe("POLL, YES/NO, CHAT, NOTICE, DIGEST, hera, conductor, risky");
    expect(filterLabel(f({ riskyOnly: true }))).toBe("risky");
  });

  it("aFilterCutsGroupsToWhatMatchesAndCountsWhatItHides", () => {
    const m = modelOf();
    m.setFilter(f({ kinds: ["notice"] }));
    expect([rows(view(m).sections.questions), rows(view(m).sections.chats)]).toEqual([[], []]);
    expect(rows(view(m).sections.notices)).toEqual(["page:0123456789abcdef0123456789abcdef", "clio:page:00112233445566778899aabbccddeeff"]);
    expect(view(m).filterBar).toBe("Filtered: NOTICE \u00B7 9 hidden (7 blocking) \u00B7 Clear");
    m.setFilter(f({ group: "my-sessions" }));
    expect(rows(view(m).sections.questions)).toEqual(["qna:9f3c0d1e2a4b", "qna:4a5b6c7d8e9f", "qna:2b3b5c56de32", "clio:qna:c1c2c3c4c5c6"]);
    expect(view(m).filterBar).toBe("Filtered: my-sessions \u00B7 4 hidden (3 blocking) \u00B7 Clear");
    expect(numbers(view(m))).toEqual(["Inbox 11 \u00B7 2 on clio", "QUESTIONS 7", "CHATS 2", "NOTICES 2"]);
    m.setFilter(null);
    expect(view(m).filterBar).toBeNull();
    expect(view(m).sections).toEqual(view(modelOf()).sections);
  });

  it("theIdleClockStartsWhenTheFilterIsSet", () => {
    const m = modelOf();
    expect([view(m).filter, view(m).filterBar]).toEqual([null, null]);
    m.expireFilter(T0 + 10_000_000);
    expect(view(m).filter).toBeNull();
    expect(m.orderedIds).toHaveLength(11);
    m.touched(T0 - 1_000_000);
    m.setFilter(f({ host: "hera" }));
    m.expireFilter(T0 + 599_000);
    expect(view(m).filter).not.toBeNull();
    m.expireFilter(T0 + 600_000);
    expect([view(m).filter, view(m).filterBar]).toEqual([null, null]);
    expect(m.orderedIds).toHaveLength(11);
    m.setFilter(f({ host: "hera" }));
    m.touched(T0 + 500_000);
    m.expireFilter(T0 + 1_099_000);
    expect(view(m).filter).not.toBeNull();
    m.expireFilter(T0 + 1_100_000);
    expect(view(m).filter).toBeNull();
  });

  // Holding (S5.7): only arrivals are held

  // The departures of an update are the rows shown when it came whose items
  // left the stream in it. A row the filter hides and a row the `sending`
  // mark took away were not shown, so their leaving names nothing; each
  // update names only its own.
  it("departedNamesOnlyTheShownRowsWhoseItemsLeftTheStreamInTheLastUpdate", () => {
    const m = modelOf();
    m.setFilter(f({ host: "andoria-08" }));
    // qna:7d0e4b1c9a2f is on hera, so the filter hides its row.
    update(m, without("qna:7d0e4b1c9a2f", "qna:9f3c0d1e2a4b"));
    expect([departed(m), m.orderedIds]).toEqual([new Set(["qna:9f3c0d1e2a4b"]), ["qna:4a5b6c7d8e9f"]]);
    // The `sending` mark takes the one row left: its item is in the stream still, and nothing departed.
    const sending = marks({ sending: ["qna:4a5b6c7d8e9f"] });
    update(m, without("qna:7d0e4b1c9a2f", "qna:9f3c0d1e2a4b"), { local: sending });
    expect([departed(m).size, m.orderedIds]).toEqual([0, []]);
    // The answer is applied: the item leaves the stream, and no row of it was shown then.
    update(m, without("qna:7d0e4b1c9a2f", "qna:9f3c0d1e2a4b", "qna:4a5b6c7d8e9f"), { local: sending });
    expect(departed(m).size).toBe(0);
    m.setFilter(null);
    update(m, without("qna:7d0e4b1c9a2f", "qna:9f3c0d1e2a4b", "qna:4a5b6c7d8e9f", "stq:nix-steward:nix-4"));
    expect(departed(m)).toEqual(new Set(["stq:nix-steward:nix-4"]));
    expect(m.orderedIds).not.toContain("stq:nix-steward:nix-4");
  });

  // The screen reads every update's departures since the generation it last
  // read: a second update before it reads, such as the outbox's flush makes
  // when it marks an answer as sending, hides none of them from
  // departedSince; a filter, which is no update, adds none.
  it("twoUpdatesBeforeTheScreenReadsHideNoDeparture", () => {
    const m = modelOf();
    const read = view(m).generation;
    expect([read, m.departedSince(read).size]).toEqual([1, 0]);
    const elsewhere = changing("qna:9f3c0d1e2a4b", { stream: null });
    update(m, elsewhere);
    update(m, elsewhere, { local: marks({ sending: ["qna:2b3b5c56de32"] }) });
    expect([departed(m).size, view(m).generation]).toEqual([0, 3]);
    expect(m.departedSince(read)).toEqual(new Set(["qna:9f3c0d1e2a4b"]));
    expect(m.departedSince(view(m).generation)).toEqual(new Set());
    // The departures of two updates apart gather until the screen reads; a filter set between them adds none.
    const next = view(m).generation;
    const fewer = elsewhere.filter((one) => one.id !== "stq:nix-steward:nix-4");
    update(m, fewer);
    m.setFilter(f({ host: "andoria-08" }));
    update(m, fewer.filter((one) => one.id !== "qna:4a5b6c7d8e9f"));
    expect(departed(m)).toEqual(new Set(["qna:4a5b6c7d8e9f"]));
    expect(m.departedSince(next)).toEqual(new Set(["stq:nix-steward:nix-4", "qna:4a5b6c7d8e9f"]));
    m.setFilter(null);
    expect(m.departedSince(view(m).generation)).toEqual(new Set());
  });

  // Two screens that draw the stream each read one update's departures, whichever reads first: a read empties nothing.
  it("twoReadersEachSeeOneUpdatesDepartures", () => {
    const m = modelOf();
    const first = view(m).generation, second = view(m).generation;
    update(m, changing("qna:9f3c0d1e2a4b", { stream: null }));
    expect(m.departedSince(first)).toEqual(new Set(["qna:9f3c0d1e2a4b"]));
    expect(m.departedSince(second)).toEqual(new Set(["qna:9f3c0d1e2a4b"]));
    expect(m.departedSince(first)).toEqual(new Set(["qna:9f3c0d1e2a4b"]));
  });

  // An item that leaves the stream and comes back before the screen reads has
  // not left it.
  it("aDepartureThatComesBackBeforeTheScreenReadsIsNone", () => {
    const m = modelOf();
    const read = view(m).generation;
    const elsewhere = changing("qna:9f3c0d1e2a4b", { stream: null });
    update(m, elsewhere);
    update(m, basicItems());
    expect(m.departedSince(read)).toEqual(new Set());
    expect(m.orderedIds).toContain("qna:9f3c0d1e2a4b");
  });

  // The rows' items in the stream's true order, pinned id by id, since
  // orderedIds is the rows' own ids and comparing the two held whatever the
  // order: the questions, the chats, then the notices, each newest first
  // with its unreachable group's items last; an arrival in its place; and
  // the filter's rows alone.
  it("theRowsItemsAreTheStreamsTrueOrder", () => {
    const m = modelOf();
    expect([m.rows.map((one) => one.id), m.orderedIds]).toEqual([ORDER, ORDER]);
    update(m, [...basicItems(), arrival("qna:2b3b5c56de32", "qna:0c0c0c0c0c0c", { since: NEWEST })]);
    expect([m.rows.map((one) => one.id), m.orderedIds]).toEqual([["qna:0c0c0c0c0c0c", ...ORDER], ["qna:0c0c0c0c0c0c", ...ORDER]]);
    m.setFilter(f({ host: "andoria-08" }));
    expect(m.rows.map((one) => one.id)).toEqual(["qna:9f3c0d1e2a4b", "qna:4a5b6c7d8e9f"]);
  });

});

describe("the stream's model: this client's own", () => {
  it("aNewModelShowsNothingAndNoNumber", () => {
    const m = new StreamModel(() => T0);
    expect(view(m)).toEqual({ sections: { questions: [], chats: [], notices: [] }, title: "Inbox", listed: null, showing: null,
      headers: { questions: "QUESTIONS", chats: "CHATS", notices: "NOTICES" }, filter: null, filterBar: null, generation: 0 });
    expect([m.orderedIds, m.rows, m.departedSince(0).size]).toEqual([[], [], 0]);
  });

  // The view is one value: a listener is told once for each change, whole, and never for a call that changed nothing.
  it("theViewIsSetOnceForEachChange", () => {
    const m = new StreamModel(() => T0);
    let told = 0;
    m.view.subscribe(() => {
      told += 1;
    });
    const tellings = (act: () => void): number => {
      const before = told;
      act();
      return told - before;
    };
    expect(tellings(() => update(m, basicItems()))).toBe(1);
    expect(tellings(() => m.setFilter(f({ host: "hera" })))).toBe(1);
    expect(tellings(() => m.touched(T0))).toBe(0);
    expect(tellings(() => m.expireFilter(T0 + FILTER_IDLE_MS - 1))).toBe(0);
    expect(tellings(() => m.expireFilter(T0 + FILTER_IDLE_MS))).toBe(1);
    expect(tellings(() => m.expireFilter(T0 + 2 * FILTER_IDLE_MS))).toBe(0);
    // An arrival is one change more, shown with the update that brings it (J91: the model holds nothing back).
    expect(tellings(() => update(m, [...basicItems(), arrival("qna:2b3b5c56de32", "qna:0c0c0c0c0c0c")]))).toBe(1);
    expect(m.orderedIds).toContain("qna:0c0c0c0c0c0c");
    expect(tellings(() => update(m, [...basicItems(), arrival("qna:2b3b5c56de32", "qna:0d0d0d0d0d0d")]))).toBe(1);
    expect(view(m).generation).toBe(3);
  });

  // A row is one of three, and its id says which: an item's own, a group's by its section and host, the outbox's one row.
  it("aRowsIdIsItsItemsItsGroupsOrTheOutboxRows", () => {
    const one = item("qna:c1c2c3c4c5c6");
    expect(rowId({ type: "item", item: one })).toBe("qna:c1c2c3c4c5c6");
    expect(rowId({ type: "unreachable", section: "notices", host: "clio", since: null, items: [one] })).toBe("unreachable-notices-clio");
    expect(rowId({ type: "notSent", count: 2 })).toBe("not-sent");
    const m = modelOf();
    const group = view(m).sections.questions.at(-1);
    expect(group?.type === "unreachable" ? [group.section, group.host, group.since] : null).toEqual(["questions", "clio", "2026-11-07T21:02:00.000Z"]);
  });

  // J82: a section is of a kind and of no run. A chat hera marks blocking
  // stands with the chats, a question of the rest with the questions and a
  // blocking notice with the notices; the filter's bar still counts by the
  // run, in whichever section the item shows.
  it("theSectionIsTheKindsAndTheBarCountsBlockingByTheRun", () => {
    const items = [...changing("chat:48d63b54-1793914207", { stream: "blocking" }).map((one) => (one.id === "qna:9f3c0d1e2a4b" ? { ...one, stream: "rest" } : one))];
    const m = modelOf({ items });
    expect(m.orderedIds).toEqual(ORDER);
    m.setFilter(f({ kinds: ["poll", "yesno", "notice"] }));
    expect(view(m).filterBar).toBe("Filtered: POLL, YES/NO, NOTICE \u00B7 2 hidden (1 blocking) \u00B7 Clear");
    m.setFilter(f({ kinds: ["chat", "notice"] }));
    expect(view(m).filterBar).toBe("Filtered: CHAT, NOTICE \u00B7 7 hidden (6 blocking) \u00B7 Clear");
    m.setFilter(null);
    // A chat that arrives blocking stands first among the chats, at once.
    const chat = arrival("chat:48d63b54-1793914207", NEW_CHAT, { stream: "blocking", since: NEWEST });
    update(m, [...items, arrival("qna:2b3b5c56de32", "qna:0c0c0c0c0c0c", { stream: "rest" }), chat]);
    expect(rows(view(m).sections.chats)).toEqual([NEW_CHAT, ...CHATS]);
  });

  // The rows that left were not resolved elsewhere, as when a pairing ends and every row goes with it.
  it("clearDepartedForgetsEveryDeparture", () => {
    const m = modelOf();
    update(m, without("qna:9f3c0d1e2a4b"));
    expect(m.departedSince(0)).toEqual(new Set(["qna:9f3c0d1e2a4b"]));
    m.clearDeparted();
    expect(m.departedSince(0)).toEqual(new Set());
    update(m, without("qna:9f3c0d1e2a4b", "qna:4a5b6c7d8e9f"));
    expect(m.departedSince(0)).toEqual(new Set(["qna:4a5b6c7d8e9f"]));
  });

  // The departures of the last hundred updates are kept, and no older one.
  it("aDepartureIsKeptForAHundredUpdatesAndNoMore", () => {
    const m = modelOf();
    const fewer = without("qna:9f3c0d1e2a4b");
    update(m, fewer);                                                   // generation 2: the departure
    for (let n = 0; n < DEPARTURES_KEPT - 1; n += 1) update(m, fewer);
    expect([view(m).generation, [...m.departedSince(0)]]).toEqual([DEPARTURES_KEPT + 1, ["qna:9f3c0d1e2a4b"]]);
    update(m, fewer);
    expect([view(m).generation, [...m.departedSince(0)]]).toEqual([DEPARTURES_KEPT + 2, []]);
  });

  // What a filter's sheet offers its choices from (S5.5): the items of the
  // newest update whatever the filter hides, in the stream's true order, an
  // arrival among them and the items being sent left out, as the rows are.
  it("theUnfilteredItemsAreTheTrueOrderWhateverTheFilterHides", () => {
    const m = modelOf();
    expect(m.unfiltered.map((one) => one.id)).toEqual(ORDER);
    expect(m.unfiltered).toEqual(m.rows);
    m.setFilter(f({ host: "andoria-08" }));
    expect(m.rows.length).toBeLessThan(ORDER.length);
    expect(m.unfiltered.map((one) => one.id)).toEqual(ORDER);
    m.setFilter(f({ kinds: ["no-such-kind"] }));
    expect([m.rows, m.unfiltered.map((one) => one.id)]).toEqual([[], ORDER]);
    // An arrival is among them, as it is in the true order; an item being sent is not.
    update(m, [...basicItems(), arrival("page:0123456789abcdef0123456789abcdef", NEW_PAGE)], { local: marks({ sending: ["qna:2b3b5c56de32"] }) });
    expect(m.unfiltered.map((one) => one.id).sort()).toEqual([...ORDER.filter((id) => id !== "qna:2b3b5c56de32"), NEW_PAGE].sort());
    expect(new StreamModel(() => T0).unfiltered).toEqual([]);
  });

  // What the page's own notifications read (J224; core/notifyHere.ts): the items the Inbox lists, the ones `listed` counts, whatever the filter hides.
  it("theListedItemsAreTheRowsTheTitleCountsWhateverTheFilterHides", () => {
    const counts = decodeCounts(BASIC.counts);
    const m = modelOf({ counts });
    expect([m.listedItems.map((one) => one.id), m.listedItems.length]).toEqual([ORDER, view(m).listed]);
    m.setFilter(f({ kinds: ["no-such-kind"] }));
    expect([m.rows, m.listedItems.map((one) => one.id), view(m).showing]).toEqual([[], ORDER, 0]);
    m.setFilter(null);
    // An item being sent is no row, and neither is one whose answer waits in the outbox, which the title does not count either (J100).
    update(m, basicItems(), { counts, local: marks({ sending: ["qna:2b3b5c56de32"], queued: ["qna:4a5b6c7d8e9f"] }) });
    const left = ORDER.filter((id) => id !== "qna:2b3b5c56de32" && id !== "qna:4a5b6c7d8e9f");
    expect([m.listedItems.map((one) => one.id), view(m).listed, m.unfiltered.some((one) => one.id === "qna:4a5b6c7d8e9f")]).toEqual([left, left.length, true]);
    // What the Inbox does not list is none of them: a steward's word, and an item out of the stream.
    const base = basicItems()[0]!;
    update(m, [{ ...base, asker: { ...base.asker, steward: "nix-steward" } }, { ...basicItems()[1]!, stream: null }], { counts });
    expect(m.listedItems).toEqual([]);
    expect(new StreamModel(() => T0).listedItems).toEqual([]);
  });

  // audit-53, Q4(a) (J126: what the numbers say and what the list shows agree). The list on screen keeps a Positron item's row off its drawing until
  // the row's text is in hand, 3 s at the most (stable.ts, `keptOff`), and until 2026-12-18 the title, the badge's number and the section's header
  // counted the item from hera's word of it: one over the rows drawn for that long. The list tells the model which rows it keeps off, and every
  // number shown is counted without them. The stream itself is what it was: its order, its rows, what the page's notifications read and the
  // update's number; and so is the number the pane beside the list is cleared by, since the row is on its way.
  it("noNumberShownCountsAnItemWhoseRowTheListKeepsOff", () => {
    const counts = decodeCounts(BASIC.counts);
    const m = modelOf({ counts });
    const whole = view(m);
    expect([numbers(whole), whole.listed, whole.showing]).toEqual([["Inbox 11 \u00B7 2 on clio", "QUESTIONS 7", "CHATS 2", "NOTICES 2"], 11, 11]);
    let told = 0;
    m.view.subscribe(() => {
      told += 1;
    });
    // A question's row and a chat's are kept off: the title and each one's own header are one lower, and nothing else is another.
    m.keepsOff(new Set(["qna:2b3b5c56de32", "chat:48d63b54-1793914207"]));
    const less = view(m);
    expect([numbers(less), less.listed, told]).toEqual([["Inbox 9 \u00B7 2 on clio", "QUESTIONS 6", "CHATS 1", "NOTICES 2"], 9, 1]);
    expect([less.showing, less.generation, less.sections, m.orderedIds, m.listedItems.map((one) => one.id)], "the stream is what it was").toEqual([11, whole.generation, whole.sections, ORDER, ORDER]);
    // The same ids told again set nothing, whatever set holds them; an update keeps them out of its numbers.
    m.keepsOff(new Set(["chat:48d63b54-1793914207", "qna:2b3b5c56de32"]));
    expect(told).toBe(1);
    update(m, basicItems(), { counts });
    expect([view(m).listed, view(m).headers.questions, told]).toEqual([9, "QUESTIONS 6", 2]);
    // An id of no item of the stream's takes nothing from a number; and under a filter the number is still the whole list's, less the rows kept off.
    m.keepsOff(new Set(["qna:2b3b5c56de32", "qna:000000000000"]));
    expect([view(m).listed, view(m).headers.chats]).toEqual([10, "CHATS 2"]);
    m.setFilter(f({ kinds: ["notice"] }));
    expect([view(m).listed, view(m).showing, view(m).headers.questions]).toEqual([10, 2, "QUESTIONS 6"]);
    m.setFilter(null);
    // The row is drawn, or the list is on screen no more: the numbers are the model's own again.
    m.keepsOff(new Set());
    expect([numbers(view(m)), view(m).listed]).toEqual([numbers(whole), 11]);
    // Before hera's first counts no number is drawn, kept off or not.
    const unheard = new StreamModel(() => T0);
    unheard.keepsOff(new Set(["qna:2b3b5c56de32"]));
    expect([view(unheard).listed, view(unheard).title]).toEqual([null, "Inbox"]);
  });

  it("theIdleTimeAndTheDeparturesKeptAreTheDesignsNumbers", () => {
    expect([FILTER_IDLE_MS, DEPARTURES_KEPT]).toEqual([600_000, 100]);
  });

  // A kind is named once, the kinds this build does not know after the four it does, uppercased and in order.
  it("theLabelSortsTheKindsItDoesNotKnowAndNamesEachOnce", () => {
    expect(filterLabel(f({ kinds: ["zeta", "chat", "digest", "zeta", "chat"] }))).toBe("CHAT, DIGEST, ZETA");
    expect(filterLabel(f())).toBe("");
  });

  // A part that is null does not narrow, and an item must match every part that is set.
  it("anItemMatchesWhenEveryPartThatIsSetDoes", () => {
    // The steward's question as hera serves it, which is no row of the Inbox now (J125): the filter's own reading of an item is held on it all the same.
    const steward = servedItems().find((one) => one.id === "stq:nix-steward:nix-4") ?? item("stq:nix-steward:nix-4");
    expect([steward.asker.steward, filterMatches(f(), steward)]).toEqual(["nix-steward", true]);
    expect(filterMatches(f({ kinds: ["poll"], host: "hera", group: "conductor" }), steward)).toBe(true);
    for (const part of [{ kinds: ["chat"] }, { host: "clio" }, { group: "my-sessions" }, { riskyOnly: true }])
      expect(filterMatches(f({ kinds: ["poll"], host: "hera", group: "conductor", ...part }), steward), JSON.stringify(part)).toBe(false);
    // An item with no group matches no filter on one.
    const gateway: Item = { ...steward, asker: { ...steward.asker, group: null } };
    expect(filterMatches(f({ group: "conductor" }), gateway)).toBe(false);
  });

  // CC-210. A session's question that lists no option is tagged `ASK` and is a poll on the wire (J236, CC-197): to
  // the filter it is a kind of its own, `ask`, and no poll. So `POLL` shows the polls that offer options, and `ASK`
  // the questions that only his words answer, by what the item is as its row reads it.
  it("aQuestionWithNoOptionIsAnAskToTheFilterAndNoPoll", () => {
    const poll = item("qna:2b3b5c56de32");
    expect([asksForWords(ASKS), filterKind(ASKS), ASKS.kind, filterKind(poll), ASK_KIND]).toEqual([true, "ask", "poll", "poll", "ask"]);
    expect([filterMatches(f({ kinds: ["poll"] }), ASKS), filterMatches(f({ kinds: ["ask"] }), ASKS)]).toEqual([false, true]);
    expect([filterMatches(f({ kinds: ["poll"] }), poll), filterMatches(f({ kinds: ["ask"] }), poll)]).toEqual([true, false]);
    // A yes/no that lists none is the same question, and no yes/no; either kind chosen beside `ask` still shows it.
    const yesNo: Item = { ...ASKS, kind: "yesno" };
    expect([filterKind(yesNo), filterMatches(f({ kinds: ["yesno"] }), yesNo), filterMatches(f({ kinds: ["yesno", "ask"] }), yesNo)]).toEqual(["ask", false, true]);
    // The other parts narrow it as they narrow any item, and no part set narrows nothing.
    expect([filterMatches(f(), ASKS), filterMatches(f({ kinds: ["ask"], host: ASKS.asker.host }), ASKS), filterMatches(f({ kinds: ["ask"], host: "no-such-host" }), ASKS)])
      .toEqual([true, true, false]);
    // Every other kind is filtered by its own name, one this build does not know too.
    for (const kind of ["chat", "notice", "survey", "digest"]) expect(filterKind({ ...poll, kind }), kind).toBe(kind);
  });

  // The kind is read off the copy that has the item's text, where the caller holds one: a Positron item is kept
  // without its options (C1.6), so until its text is read nothing says that it lists none, and it is the poll that
  // its row is tagged. The other parts are read off the item as it is held.
  it("aWithheldItemIsThePollItIsTaggedUntilItsTextIsRead", () => {
    const withheld: Item = { ...ASKS, positron: true, withheld: true, options: null };
    expect([asksForWords(withheld), filterKind(withheld)]).toEqual([false, "poll"]);
    expect([filterMatches(f({ kinds: ["poll"] }), withheld), filterMatches(f({ kinds: ["ask"] }), withheld)]).toEqual([true, false]);
    const read: Item = { ...ASKS, positron: true };
    expect([filterMatches(f({ kinds: ["poll"] }), withheld, read), filterMatches(f({ kinds: ["ask"] }), withheld, read)]).toEqual([false, true]);
    // Only the kind is the copy's to say.
    const elsewhere: Item = { ...read, asker: { ...read.asker, host: "clio" } };
    expect(filterMatches(f({ kinds: ["ask"], host: withheld.asker.host }), withheld, elsewhere)).toBe(true);
  });

  // The bar and the sheet name `ASK` after `POLL`, by the row's own tag.
  it("theLabelNamesAskAfterPoll", () => {
    expect(NAMED_FIRST).toEqual(["poll", "ask", "yesno", "chat", "notice"]);
    expect(filterLabel(f({ kinds: ["notice", "ask", "yesno", "poll", "chat"] }))).toBe("POLL, ASK, YES/NO, CHAT, NOTICE");
    expect([filterLabel(f({ kinds: ["ask"] })), filterKindTag("ask"), filterKindTag("poll"), filterKindTag("digest")]).toEqual(["ASK", "ASK", "POLL", "DIGEST"]);
    expect(filterKindTag(ASK_KIND)).toBe(L.askTag);
  });

  // A filter that was set to `poll` before this build knew the ask, or is set to it now, shows the polls that offer
  // options and hides the ask, which its bar counts among what it hides; `ask` shows the ask alone. Nothing that is
  // counted changes with either: the title and the sections' headers count the rows the Inbox lists.
  it("aFilterOfPollHidesTheAskAndAFilterOfAskShowsItAlone", () => {
    const items = [...basicItems(), ASKS];
    const counts = { ...countsNow(), questions: 8 };
    const m = modelOf({ items, counts });
    // The sample's five polls that the stream holds, each with its options; its twelfth item is answered, and in no stream.
    const polls = ["qna:2b3b5c56de32", "qna:7d0e4b1c9a2f", "qna:c1c2c3c4c5c6", "stq:ingest-steward:ingest-2", "stq:nix-steward:nix-4"];
    expect(m.orderedIds).toContain(ASKS.id);
    const unfiltered = numbers(view(m));
    m.setFilter(f({ kinds: ["poll"] }));
    expect([m.orderedIds.includes(ASKS.id), [...m.orderedIds].sort()]).toEqual([false, polls]);
    // Hidden: the ask and the two yes/no, which block, and the two chats and the two notices.
    expect(view(m).filterBar).toBe("Filtered: POLL \u00B7 7 hidden (3 blocking) \u00B7 Clear");
    expect(numbers(view(m))).toEqual(unfiltered);
    m.setFilter(f({ kinds: ["ask"] }));
    expect(m.orderedIds).toEqual([ASKS.id]);
    expect(view(m).filterBar).toBe("Filtered: ASK \u00B7 11 hidden (7 blocking) \u00B7 Clear");
    expect(numbers(view(m))).toEqual(unfiltered);
    m.setFilter(f({ kinds: ["poll", "ask"] }));
    expect([...m.orderedIds].sort()).toEqual([...polls, ASKS.id].sort());
    // What the sheet offers its choices from holds the ask whatever the filter hides.
    m.setFilter(f({ kinds: ["poll"] }));
    expect(m.unfiltered.map((one) => one.id)).toContain(ASKS.id);
  });

  // A Positron ask is held without its options, and is the poll that its row is tagged; once the session holds the
  // copy with its text (`whole`), the next arranging of the stream has it as the ask that its row is then tagged.
  it("aPositronAskIsAPollToTheFilterUntilTheSessionHoldsItsText", () => {
    const withheld: Item = { ...ASKS, positron: true, withheld: true, options: null };
    const items = [...basicItems(), withheld];
    const m = modelOf({ items, counts: { ...countsNow(), questions: 8 } });
    m.setFilter(f({ kinds: ["poll"] }));
    expect(m.orderedIds).toContain(ASKS.id);
    m.setFilter(f({ kinds: ["ask"] }));
    expect(m.orderedIds).toEqual([]);
    m.whole = (one) => (one.id === ASKS.id ? { ...ASKS, positron: true } : one);
    update(m, items, { counts: { ...countsNow(), questions: 8 } });
    expect(m.orderedIds).toEqual([ASKS.id]);
    expect(view(m).filterBar).toBe("Filtered: ASK \u00B7 11 hidden (7 blocking) \u00B7 Clear");
    m.setFilter(f({ kinds: ["poll"] }));
    expect(m.orderedIds).not.toContain(ASKS.id);
    // The row it stands for is the item as it is held, never the copy.
    m.setFilter(f({ kinds: ["ask"] }));
    expect(m.rows).toEqual([withheld]);
    // The copy gone again, as at a purge, it is the poll it is tagged from the next arranging on.
    m.whole = (one) => one;
    update(m, items, { counts: { ...countsNow(), questions: 8 } });
    expect(m.orderedIds).toEqual([]);
    m.setFilter(f({ kinds: ["poll"] }));
    expect(m.orderedIds).toContain(ASKS.id);
  });
});
