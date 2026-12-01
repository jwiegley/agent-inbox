// The stream's model (S5; J82; J91): three sections by kind, each oldest
// `since` first, the gateway's numbers, the filter, and the arrivals held
// behind the pill, which the model still does where it is asked and the list
// no longer asks for (J91; stable.test.ts). Three groups of tests.
//
// Since J82 the web's stream is laid out by what an item is, the questions,
// the chats and the notices, where the Swift's has a blocking run and the
// rest, each oldest first. A test of the Swift's whose subject that changed
// stands here under a name of the new rule, and the port's map names it for
// the Swift's (test/ledger/map.json); every other keeps its Swift name, with
// what it expects in the new order.
//
// The first is the plan's own cases, on items made by `mk`. The second and
// the third are StreamModelTests.swift and StreamModelContractTests.swift
// translated, each test under its Swift name: the Swift's fixture stream is
// the sample stream-basic, each of its events read by decodeEvent as a sync
// serves it; a moment is a number of milliseconds where the Swift has a Date;
// a Swift Set of kinds is an array; and what the Swift reads off its model
// (`title`, `pill`, `filter`, `filterBar`, `generation`, and its rows, here
// `sections`) is read off the model's one view here. The Swift's `departed`, the rows that
// left in the last update, is `departedSince` of the generation before it.
// The last group is this client's own.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7" and the pill's arrow "\u2191".
import { beforeEach, describe, expect, it } from "vitest";
import { filterLabel, filterMatches } from "../../../src/core/stream/filter";
import type { StreamFilter } from "../../../src/core/stream/filter";
import { NO_MARKS } from "../../../src/core/stream/local";
import type { LocalState, Run } from "../../../src/core/stream/local";
import { DEPARTURES_KEPT, FILTER_IDLE_MS, StreamModel, rowId } from "../../../src/core/stream/model";
import type { StreamRow, StreamView } from "../../../src/core/stream/model";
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
import { fixture } from "../../support/node";
import { itemEvent } from "../../support/pages";

// The sample stream-basic: the log's events, each naming the sample of its
// item, and the counts and the health every sync serves beside them.
const BASIC = parseJson(fixture("stream-basic")) as { events: { seq: number; item: string }[]; counts: JsonValue; health: JsonValue };

// The sample's items as a sync serves them, in the order of its events: each
// event's sample with the event's seq as its own and no context, read by
// decodeEvent (Fixtures.streamBasicItems).
function basicItems(): Item[] {
  return BASIC.events.map((entry) => {
    const event = decodeEvent(parseJson(JSON.stringify(itemEvent(entry.seq, entry.item, { context: null }))));
    if (event.payload.type !== "item") throw new Error("the sample " + entry.item + " did not read as an item");
    return event.payload.item;
  });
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
function marks(of: { sending?: string[]; queued?: string[]; notSent?: Partial<Record<Run, number>> }): LocalState {
  return {
    ...NO_MARKS,
    sending: new Set(of.sending ?? []),
    queued: new Set(of.queued ?? []),
    notSent: { blocking: of.notSent?.blocking ?? 0, rest: of.notSent?.rest ?? 0 },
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
  return { kinds: [], host: null, group: null, steward: null, topic: null, riskyOnly: false, ...parts };
}

// The sample's questions, chats and notices on the hosts that are reached, each oldest first (J91).
const QUESTIONS = ["qna:2b3b5c56de32", "qna:7d0e4b1c9a2f", "qna:4a5b6c7d8e9f", "qna:9f3c0d1e2a4b", "stq:ingest-steward:ingest-2", "stq:nix-steward:nix-4"];
const CHATS = ["chat:48d63b54-1793914207", "page:fedcba9876543210fedcba9876543210"];
const NOTICES = ["page:0123456789abcdef0123456789abcdef"];

// The sample's rows in the stream's true order: the questions, the chats and the notices, each oldest first with clio's item last.
const ORDER = [...QUESTIONS, "qna:c1c2c3c4c5c6", ...CHATS, ...NOTICES, "page:00112233445566778899aabbccddeeff"];

// A moment after every `since` of the sample: an arrival asked then stands last in its section, before its unreachable hosts' groups.
const NEWEST = "2026-11-07T22:19:00.000Z";

// The row of the item `id` among those the model shows, in whichever section; null where none is shown.
function shownItem(m: StreamModel, id: string): Item | null {
  for (const row of [...view(m).sections.questions, ...view(m).sections.chats, ...view(m).sections.notices])
    if (row.type === "item" && row.item.id === id) return row.item;
  return null;
}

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
  it("threeSectionsOldestFirstUnreachableLast", () => {
    const a = mk(1, "blocking", 3, "hera"), b = mk(2, "rest", 9, "hera", "yesno"), c = mk(3, "blocking", 5, "clio");
    const d = mk(4, "rest", 60, "hera", "chat"), e = mk(5, "blocking", 30, "hera", "chat");
    const g = mk(6, "rest", 120, "clio", "notice"), h = mk(7, "rest", 1, "hera", "notice"), u = mk(8, "rest", 2, "hera", "digest");
    model.update([g, d, b, u, c, a, h, e], counts, down, { ...NO_MARKS, notSent: { blocking: 1, rest: 2 } });
    const v = model.view.get();
    expect(ids(v.sections.questions)).toEqual(["not-sent", b.id, a.id, "unreachable-questions-clio"]);
    expect(ids(v.sections.chats)).toEqual([d.id, e.id]);
    expect(ids(v.sections.notices)).toEqual([u.id, h.id, "unreachable-notices-clio"]);
    expect(model.orderedIds).toEqual([b.id, a.id, c.id, d.id, e.id, u.id, h.id, g.id]);
    expect(numbers(v)).toEqual(["Inbox 44 \u00B7 11 on clio", "QUESTIONS 9", "CHATS 3", "NOTICES 32"]);   // counts', never the rows'
    expect(model.keyedIds(new Set())).toEqual([b.id, a.id, d.id, e.id, u.id, h.id]);                // a closed group's rows take no key
    expect(model.keyedIds(new Set(["unreachable-questions-clio"]))).toEqual([b.id, a.id, c.id, d.id, e.id, u.id, h.id]);
    expect([model.keyTarget("next", null, new Set()), model.keyTarget("next", b.id, new Set()), model.keyTarget("previous", b.id, new Set())]).toEqual([b.id, a.id, null]);
    expect([model.keyTarget("next", a.id, new Set()), model.keyTarget("previous", u.id, new Set())]).toEqual([d.id, e.id]);   // the keys go on from one section into the next
  });

  // Two items asked at the same moment stand by their ids, in each section.
  it("aSectionsItemsOfOneMomentStandByTheirIds", () => {
    const a = mk(3, "rest", 5, "hera"), b = mk(1, "blocking", 5, "hera"), c = mk(2, "rest", 5, "hera"), d = mk(9, "rest", 5, "hera", "chat"), e = mk(4, "rest", 5, "hera", "chat");
    model.update([a, b, c, d, e], counts, null, NO_MARKS);
    expect(model.orderedIds).toEqual([b.id, c.id, a.id, e.id, d.id]);
  });

  it("holdingKeepsWhatJohnSees", () => {
    const a = mk(1, "blocking", 3, "hera"), b = mk(2, "rest", 9, "hera"), n1 = mk(6, "blocking", 1, "hera"), n2 = mk(7, "rest", 1, "hera");
    model.update([a, b], counts, null, NO_MARKS);
    model.setHolding(true, "touch");
    model.update([b, n1, n2], counts, null, NO_MARKS);                    // a left; two arrived
    expect(model.displayedIds).toEqual([b.id]);                           // the departure applied at once, the arrivals wait
    expect(model.orderedIds).toEqual([b.id, n1.id, n2.id]);               // the oldest first, each in its place
    expect(model.view.get().pill).toBe("1 new blocking \u2191");
    expect([...model.departedSince(1)]).toEqual([a.id]);
    model.setHolding(true, "scroll"); model.setHolding(false, "touch");
    expect(model.displayedIds).toEqual([b.id]);                           // any holder holds
    model.setHolding(false, "scroll");
    expect([model.displayedIds, model.view.get().pill]).toEqual([[b.id, n1.id, n2.id], null]);
  });

  it("filtersNeverHideSilently", async () => {
    model.update([mk(1, "blocking", 3, "hera"), mk(2, "blocking", 4, "andoria-08"), mk(3, "rest", 5, "hera")], counts, null, NO_MARKS);
    model.setFilter({ kinds: [], host: "andoria-08", group: null, steward: null, topic: null, riskyOnly: false });
    const v = model.view.get();
    expect(v.filterBar).toBe("Filtered: andoria-08 \u00B7 2 hidden (1 blocking) \u00B7 Clear");
    expect(numbers(v)).toEqual(["Inbox 44 \u00B7 11 on clio", "QUESTIONS 9", "CHATS 3", "NOTICES 32"]);   // a filter changes no number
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
  it("threeSectionsOldestFirstUnreachableLast", () => {
    const v = view(modelOf());
    expect(ids(v.sections.questions)).toEqual([...QUESTIONS, 'clio:["qna:c1c2c3c4c5c6"]']);
    expect(ids(v.sections.chats)).toEqual(CHATS);
    expect(ids(v.sections.notices)).toEqual([...NOTICES, 'clio:["page:00112233445566778899aabbccddeeff"]']);
    expect(numbers(v)).toEqual(["Inbox 11 \u00B7 2 on clio", "QUESTIONS 7", "CHATS 2", "NOTICES 2"]);
  });

  it("localMarks", () => {
    const m = modelOf({ local: marks({ sending: ["qna:2b3b5c56de32"], queued: ["qna:4a5b6c7d8e9f"], notSent: { blocking: 2 } }) });
    expect(ids(view(m).sections.questions)[0]).toBe("notSent:2");
    expect(m.orderedIds).not.toContain("qna:2b3b5c56de32");
    expect(m.orderedIds).toContain("qna:4a5b6c7d8e9f");
  });

  it("filtersNeverHideSilently", () => {
    const m = modelOf();
    m.setFilter(f({ host: "andoria-08" }));
    expect(m.orderedIds).toEqual(["qna:4a5b6c7d8e9f", "qna:9f3c0d1e2a4b"]);
    expect(view(m).filterBar).toBe("Filtered: andoria-08 \u00B7 9 hidden (5 blocking) \u00B7 Clear");
    expect(view(m).title).toBe("Inbox 11 \u00B7 2 on clio");
    m.touched(T0);
    m.expireFilter(T0 + 599_000);
    expect(view(m).filter).not.toBeNull();
    m.expireFilter(T0 + 600_000);
    expect(view(m).filter).toBeNull();
  });

  // Only the arrival is held; the change shows at once, and orderedIds is the true order.
  it("holdingKeepsWhatJohnSees", () => {
    const m = modelOf();
    m.setHolding(true);
    const items = basicItems();
    const first = items[0];
    if (first === undefined) throw new Error("the sample stream-basic is empty");
    const changed: Item = { ...first, rev: 2, ask: "Changed?" };
    const late: Item = { ...changed, id: "qna:0a0a0a0a0a0a", tag: "0a0a0a0a0a0a0a0a" };
    m.update([changed, ...items.slice(1), late], countsNow(), basicHealth(), marks({}));
    expect(shownItem(m, first.id)?.rev).toBe(2);
    expect(view(m).pill).toBe("1 new blocking \u2191");
    expect(m.displayedIds).not.toContain("qna:0a0a0a0a0a0a");
    expect(m.orderedIds).toContain("qna:0a0a0a0a0a0a");
    m.releaseHeld();
    expect(shownItem(m, first.id)?.rev).toBe(2);
    expect(view(m).pill).toBeNull();
    expect(m.displayedIds).toContain("qna:0a0a0a0a0a0a");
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

  // The Swift's runsSortBySinceThenIdWhateverTheOrderTheyCameIn, under J82's sections and J91's order: the oldest first, and a tie by id.
  it("sectionsSortOldestFirstThenByIdWhateverTheOrderTheyCameIn", () => {
    const tie = "2026-11-07T22:14:00.000Z";  // qna:2b3b5c56de32 now ties with qna:9f3c0d1e2a4b
    for (const items of [changing("qna:2b3b5c56de32", { since: tie }), changing("qna:2b3b5c56de32", { since: tie }).reverse()]) {
      const m = modelOf({ items });
      expect(rows(view(m).sections.questions)).toEqual(["qna:7d0e4b1c9a2f", "qna:4a5b6c7d8e9f", "qna:2b3b5c56de32", "qna:9f3c0d1e2a4b",
        "stq:ingest-steward:ingest-2", "stq:nix-steward:nix-4", "clio:qna:c1c2c3c4c5c6"]);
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
    expect(rows(view(m).sections.questions)).toEqual(["qna:2b3b5c56de32", "qna:7d0e4b1c9a2f", "stq:ingest-steward:ingest-2", "stq:nix-steward:nix-4",
      "andoria-08:qna:4a5b6c7d8e9f,qna:9f3c0d1e2a4b", "clio:qna:c1c2c3c4c5c6"]);
    const sinces = view(m).sections.questions.flatMap((row) => (row.type === "unreachable" ? [row.host + " " + (row.since ?? "nil")] : []));
    expect(sinces).toEqual(["andoria-08 " + andoriaSince, "clio " + clioSince]);
    expect(rows(view(m).sections.chats)).toEqual(CHATS);
    expect(rows(view(m).sections.notices)).toEqual([...NOTICES, "clio:page:00112233445566778899aabbccddeeff"]);
    expect(m.orderedIds).toEqual(["qna:2b3b5c56de32", "qna:7d0e4b1c9a2f", "stq:ingest-steward:ingest-2", "stq:nix-steward:nix-4",
      "qna:4a5b6c7d8e9f", "qna:9f3c0d1e2a4b", "qna:c1c2c3c4c5c6", ...CHATS, ...NOTICES, "page:00112233445566778899aabbccddeeff"]);
  });

  it("withoutHealthNoHostIsUnreachable", () => {
    const m = modelOf({ health: null });
    expect(rows(view(m).sections.questions)).toEqual(["qna:c1c2c3c4c5c6", ...QUESTIONS]);
    expect(rows(view(m).sections.chats)).toEqual(CHATS);
    expect(rows(view(m).sections.notices)).toEqual(["page:0123456789abcdef0123456789abcdef", "page:00112233445566778899aabbccddeeff"]);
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
    expect(rows(view(m).sections.questions)).toEqual(["qna:0b0b0b0b0b0b", "qna:2b3b5c56de32", "qna:7d0e4b1c9a2f", "qna:9f3c0d1e2a4b",
      "stq:ingest-steward:ingest-2", "stq:nix-steward:nix-4", "clio:qna:c1c2c3c4c5c6"]);
    expect(rows(view(m).sections.chats)).toEqual(CHATS);
    expect(rows(view(m).sections.notices)).toEqual([...NOTICES, NEW_PAGE, "clio:page:00112233445566778899aabbccddeeff"]);
    expect(m.orderedIds).not.toContain("qna:4a5b6c7d8e9f");
    expect(m.orderedIds).not.toContain("qna:e1e2e3e4e5e6");
    const held = modelOf();
    held.setHolding(true);
    update(held, [...basicItems(), later]);
    expect(view(held).pill).toBe("1 new \u2191");
  });

  // The Swift's notSentHeadsEachRunThatHasAnyAndIsNoItem, under J82's rule:
  // the answers not sent are answers to questions, and one row over those of
  // both runs heads the questions.
  it("notSentHeadsTheQuestionsAsOneRowAndIsNoItem", () => {
    const m = modelOf({ local: marks({ notSent: { blocking: 1, rest: 3 } }) });
    expect([rows(view(m).sections.questions)[0], rows(view(m).sections.chats)[0], rows(view(m).sections.notices)[0]])
      .toEqual(["notSent:4", "chat:48d63b54-1793914207", "page:0123456789abcdef0123456789abcdef"]);
    expect(m.orderedIds).toEqual(modelOf().orderedIds);
    m.setFilter(f({ host: "andoria-08" }));
    expect(rows(view(m).sections.questions)).toEqual(["notSent:4", "qna:4a5b6c7d8e9f", "qna:9f3c0d1e2a4b"]);
    expect([view(m).sections.chats, view(m).sections.notices]).toEqual([[], []]);
    expect(view(m).filterBar).toBe("Filtered: andoria-08 \u00B7 9 hidden (5 blocking) \u00B7 Clear");
    // Those of one run alone are counted as they are, and with none there is no row; the row heads the questions though no question is left.
    expect(rows(view(modelOf({ local: marks({ notSent: { rest: 3 } }) })).sections.questions)[0]).toBe("notSent:3");
    expect(rows(view(modelOf({ local: marks({}) })).sections.questions)[0]).toBe("qna:2b3b5c56de32");
    const none = modelOf({ items: basicItems().filter((one) => one.kind === "chat"), local: marks({ notSent: { blocking: 2 } }) });
    expect([rows(view(none).sections.questions), rows(view(none).sections.chats)]).toEqual([["notSent:2"], CHATS]);
  });

  // The Swift's rowIdsAreUniqueAcrossBothRuns, under J82's rule.
  it("rowIdsAreUniqueAcrossTheSections", () => {
    const m = modelOf({ local: marks({ notSent: { blocking: 1, rest: 2 } }) });
    const questions = view(m).sections.questions.map(rowId), chats = view(m).sections.chats.map(rowId), notices = view(m).sections.notices.map(rowId);
    expect(new Set([...questions, ...chats, ...notices]).size).toBe(questions.length + chats.length + notices.length);
    expect(questions.slice(0, 2)).toEqual(["not-sent", "qna:2b3b5c56de32"]);
    expect(questions.at(-1)).toBe("unreachable-questions-clio");
    expect([chats, notices.at(-1)]).toEqual([CHATS, "unreachable-notices-clio"]);
  });

  // Numbers

  it("everyNumberShownIsTheGatewaysCounts", () => {
    const counts: Counts = { unread: 44, blocking: 12, rest: 32, badge: 9, check: 1, unreachable: { clio: 11, ares: 3 }, questions: 13, chats: 21, notices: 10 };
    const m = modelOf({ counts, local: marks({ sending: ["qna:2b3b5c56de32"] }) });
    expect(numbers(view(m))).toEqual(["Inbox 44 \u00B7 3 on ares \u00B7 11 on clio", "QUESTIONS 13", "CHATS 21", "NOTICES 10"]);
    // The bar's numbers are the rows the filter hides, of the 10 shown without it; the title stays the gateway's.
    m.setFilter(f({ host: "andoria-08" }));
    expect(view(m).filterBar).toBe("Filtered: andoria-08 \u00B7 8 hidden (4 blocking) \u00B7 Clear");
    expect(numbers(view(m))).toEqual(["Inbox 44 \u00B7 3 on ares \u00B7 11 on clio", "QUESTIONS 13", "CHATS 21", "NOTICES 10"]);
    expect(view(modelOf({ counts: { unread: 11, blocking: 7, rest: 4, badge: 6, check: 0, unreachable: {} } })).title).toBe("Inbox 11");
    const unsynced = modelOf({ counts: null });
    expect(numbers(view(unsynced))).toEqual(["Inbox", "QUESTIONS", "CHATS", "NOTICES"]);
    expect(unsynced.orderedIds).toHaveLength(11);
  });

  // J82: a gateway older than the sections sends their headers no number,
  // and so do the counts a device kept from one. Each header then reads its
  // words alone, as before the first sync: the rows are there and in their
  // order, the title keeps the gateway's own number, and no row is counted
  // in a number's place, since what the list shows is not what the stream
  // holds while arrivals wait or a filter is on. One number sent is shown by
  // itself, and a 0 is a number.
  it("aGatewayThatSendsNoSectionCountsLeavesTheHeadersTheirWordsAlone", () => {
    const older = modelOf({ counts: basicCounts() });
    expect(numbers(view(older))).toEqual(["Inbox 11 \u00B7 2 on clio", "QUESTIONS", "CHATS", "NOTICES"]);
    expect([older.orderedIds, view(older).sections]).toEqual([ORDER, view(modelOf()).sections]);
    expect(numbers(view(modelOf({ counts: { ...basicCounts(), chats: 2 } })))).toEqual(["Inbox 11 \u00B7 2 on clio", "QUESTIONS", "CHATS 2", "NOTICES"]);
    expect(numbers(view(modelOf({ counts: { ...basicCounts(), questions: 0, chats: 0, notices: 0 } })))).toEqual(["Inbox 11 \u00B7 2 on clio", "QUESTIONS 0", "CHATS 0", "NOTICES 0"]);
    // The next counts, from a gateway that sends them, give each header its number.
    update(older, basicItems());
    expect(numbers(view(older))).toEqual(["Inbox 11 \u00B7 2 on clio", "QUESTIONS 7", "CHATS 2", "NOTICES 2"]);
  });

  // Filters

  it("eachPartOfAFilterNarrows", () => {
    const shown = (filter: StreamFilter): string[] => {
      const m = modelOf();
      m.setFilter(filter);
      return m.orderedIds;
    };
    expect(shown(f({ kinds: ["notice"] }))).toEqual(["page:0123456789abcdef0123456789abcdef", "page:00112233445566778899aabbccddeeff"]);
    expect(shown(f({ kinds: ["yesno", "chat"] }))).toEqual(["qna:4a5b6c7d8e9f", "qna:9f3c0d1e2a4b", ...CHATS]);
    expect(shown(f({ group: "conductor" }))).toEqual(["stq:ingest-steward:ingest-2", "stq:nix-steward:nix-4",
      "page:0123456789abcdef0123456789abcdef"]);
    expect(shown(f({ steward: "nix-steward" }))).toEqual(["stq:nix-steward:nix-4"]);
    expect(shown(f({ topic: "ingest" }))).toEqual(["stq:ingest-steward:ingest-2"]);
    expect(shown(f({ riskyOnly: true }))).toEqual(["qna:7d0e4b1c9a2f", "qna:4a5b6c7d8e9f", "qna:9f3c0d1e2a4b"]);
    expect(shown(f({ kinds: ["poll"], host: "hera", group: "conductor" }))).toEqual(["stq:ingest-steward:ingest-2", "stq:nix-steward:nix-4"]);
    expect(shown(f())).toEqual(modelOf().orderedIds);
  });

  it("riskyOnlyKeepsEveryLevelButRoutine", () => {
    const routine = item("qna:2b3b5c56de32"), guarded = item("qna:7d0e4b1c9a2f"), risky = item("qna:4a5b6c7d8e9f");
    const unknown: Item = { ...routine, risk: { ...routine.risk, level: "severe" } };
    const filter = f({ riskyOnly: true });
    expect([unknown, guarded, risky, routine].map((one) => filterMatches(filter, one))).toEqual([true, true, true, false]);
  });

  it("theLabelNamesEveryPartInOrder", () => {
    const all: StreamFilter = { kinds: ["notice", "digest", "chat", "poll", "yesno"], host: "hera", group: "conductor", steward: "nix-steward",
      topic: "nix-config", riskyOnly: true };
    expect(filterLabel(all)).toBe("POLL, YES/NO, CHAT, NOTICE, DIGEST, hera, conductor, nix-steward, +nix-config, risky");
    expect(filterLabel(f({ topic: "ingest" }))).toBe("+ingest");
    expect(filterLabel(f({ riskyOnly: true }))).toBe("risky");
  });

  it("aFilterCutsGroupsToWhatMatchesAndCountsWhatItHides", () => {
    const m = modelOf();
    m.setFilter(f({ kinds: ["notice"] }));
    expect([rows(view(m).sections.questions), rows(view(m).sections.chats)]).toEqual([[], []]);
    expect(rows(view(m).sections.notices)).toEqual(["page:0123456789abcdef0123456789abcdef", "clio:page:00112233445566778899aabbccddeeff"]);
    expect(view(m).filterBar).toBe("Filtered: NOTICE \u00B7 9 hidden (7 blocking) \u00B7 Clear");
    m.setFilter(f({ group: "my-sessions" }));
    expect(rows(view(m).sections.questions)).toEqual(["qna:2b3b5c56de32", "qna:4a5b6c7d8e9f", "qna:9f3c0d1e2a4b", "clio:qna:c1c2c3c4c5c6"]);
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

  it("arrivalsInTheRestAloneReadNew", () => {
    const m = modelOf();
    m.setHolding(true);
    const two = [arrival("page:0123456789abcdef0123456789abcdef", NEW_PAGE), arrival("chat:48d63b54-1793914207", NEW_CHAT)];
    update(m, [...basicItems(), ...two]);
    expect(view(m).pill).toBe("2 new \u2191");
    expect(m.displayedIds).not.toContain(NEW_PAGE);
    expect(m.displayedIds).not.toContain(NEW_CHAT);
    update(m, [...basicItems(), ...two, arrival("qna:2b3b5c56de32", "qna:0c0c0c0c0c0c")]);
    expect(view(m).pill).toBe("1 new blocking \u2191");
    m.setHolding(false);
    expect(view(m).pill).toBeNull();
    expect(m.displayedIds).toEqual(expect.arrayContaining([NEW_PAGE, NEW_CHAT, "qna:0c0c0c0c0c0c"]));
  });

  // The pass and the pager take orderedIds, so it holds nothing back: it is the order a model that never held would show.
  it("theTrueOrderHasTheHeldArrivalsInPlaceAndTheShownOrderLacksThem", () => {
    const m = modelOf();
    m.setHolding(true);
    const arrivals = [arrival("qna:2b3b5c56de32", "qna:0c0c0c0c0c0c", { since: NEWEST }), arrival("page:0123456789abcdef0123456789abcdef", NEW_PAGE, { since: NEWEST })];
    update(m, [...basicItems(), ...arrivals]);
    expect(m.orderedIds).toEqual(modelOf({ items: [...basicItems(), ...arrivals] }).orderedIds);
    // What was asked last stands last in its section, before its unreachable hosts' items: the question after the last question reached, the notice after the last notice reached.
    expect([m.orderedIds[m.orderedIds.indexOf("qna:0c0c0c0c0c0c") - 1], m.orderedIds[m.orderedIds.indexOf(NEW_PAGE) - 1]]).toEqual(["stq:nix-steward:nix-4", "page:0123456789abcdef0123456789abcdef"]);
    expect([m.displayedIds, view(m).pill]).toEqual([modelOf().orderedIds, "1 new blocking \u2191"]);
    m.releaseHeld();
    expect([m.displayedIds, view(m).pill]).toEqual([m.orderedIds, null]);
  });

  it("whileHoldingADepartureAndTheDevicesOwnMarksApplyAtOnceWithTheNewNumbers", () => {
    const m = modelOf();
    m.setHolding(true);
    const fewer: Counts = { unread: 9, blocking: 5, rest: 4, badge: 4, check: 0, unreachable: { clio: 2 }, questions: 5, chats: 2, notices: 2 };
    const own = marks({ sending: ["qna:4a5b6c7d8e9f"], notSent: { blocking: 2 } });
    update(m, changing("qna:2b3b5c56de32", { stream: null }), { counts: fewer, local: own });
    const left = modelOf().orderedIds.filter((id) => id !== "qna:2b3b5c56de32" && id !== "qna:4a5b6c7d8e9f");
    expect([m.displayedIds, m.orderedIds]).toEqual([left, left]);
    expect([rows(view(m).sections.questions)[0], view(m).pill]).toEqual(["notSent:2", null]);
    // Only the row that left the stream departed; the device's own answer took the other away.
    expect(departed(m)).toEqual(new Set(["qna:2b3b5c56de32"]));
    expect(numbers(view(m))).toEqual(["Inbox 9 \u00B7 2 on clio", "QUESTIONS 5", "CHATS 2", "NOTICES 2"]);
  });

  // Hera takes the item of a write of this device's out of the stream,
  // `held`, while its hold lasts, a Mark read's as an answer's; an Undo gives
  // it back. It is the device's own mark lifted, so its row comes back in
  // place at once though the list holds, the mark lifted before the item came
  // back or with it, and whether the list held when it left or not. An item
  // that left with no mark of the device's on it, and comes back, is still an
  // arrival.
  it("whileHoldingARowHeraHeldForTheDevicesOwnWriteComesBackAtOnce", () => {
    const notice = "page:0123456789abcdef0123456789abcdef", poll = "qna:2b3b5c56de32";
    const marked = marks({ sending: [notice] });
    // Held, as hera gives it while the hold lasts (an item settled out of the stream is let go).
    const held = (): Item[] => changing(notice, { stream: null, state: "held" });
    for (const holdingWhenItLeft of [false, true]) {
      const m = modelOf();
      m.setHolding(holdingWhenItLeft);
      update(m, basicItems(), { local: marked });
      update(m, held(), { local: marked });
      m.setHolding(true);
      update(m, held());
      update(m, changing(poll, { stream: null }));
      update(m, basicItems());
      expect([m.displayedIds, view(m).pill], "holding when it left: " + holdingWhenItLeft)
        .toEqual([modelOf().orderedIds.filter((id) => id !== poll), "1 new blocking \u2191"]);
    }
  });

  // Once a write of this device's has applied, its mark lifted and its item
  // settled out of the stream, a later return of the item, as a Mark read's
  // after its hours, is an arrival while the list holds, not the device's own
  // mark lifted. While its item is still `held` or `sending`, it is kept, as
  // for an Undo.
  it("whileHoldingAnItemWhoseWriteAppliedComesBackAsAnArrival", () => {
    const notice = "page:0123456789abcdef0123456789abcdef";
    const marked = marks({ sending: [notice] });
    const m = modelOf();
    update(m, basicItems());
    m.setHolding(true);
    update(m, changing(notice, { stream: null, state: "held" }), { local: marked });
    update(m, changing(notice, { stream: null, state: "held" }));
    expect(m.awaitingReturn, "held: kept, its Undo may give it back").toEqual(new Set([notice]));
    update(m, changing(notice, { stream: null, state: "marked_read" }));
    expect(m.awaitingReturn).toEqual(new Set());
    update(m, basicItems());
    expect(m.displayedIds).toEqual(modelOf().orderedIds.filter((id) => id !== notice));
    expect(view(m).pill).not.toBeNull();
    m.setHolding(false);
    expect([m.displayedIds, view(m).pill]).toEqual([modelOf().orderedIds, null]);
  });

  // The stream holds its arrivals while any holder holds, a finger on the
  // list or the list scrolled away from its top; a holder that lets go
  // releases nothing while another still holds, and the last to let go
  // releases them.
  it("arrivalsAreHeldWhileAnyHolderHolds", () => {
    const m = modelOf();
    update(m, changing("qna:2b3b5c56de32", { stream: null }));
    m.setHolding(true, "window A");
    m.setHolding(true, "window B");
    update(m, basicItems());
    expect(view(m).pill).toBe("1 new blocking \u2191");
    m.setHolding(false, "window B");
    expect(view(m).pill, "window A still holds").toBe("1 new blocking \u2191");
    m.setHolding(false, "window B");
    expect(view(m).pill).toBe("1 new blocking \u2191");
    m.setHolding(false, "window A");
    expect([view(m).pill, m.displayedIds]).toEqual([null, modelOf().orderedIds]);
  });

  // A row the `sending` mark took away comes back in place at once when the
  // mark is lifted (Undo, or a refusal): it never left the stream. An item
  // that left the stream and comes back is an arrival, held like any other.
  it("whileHoldingALiftedSendingMarkReturnsItsRowAndAReturnToTheStreamIsHeld", () => {
    const m = modelOf();
    m.setHolding(true);
    update(m, changing("qna:2b3b5c56de32", { stream: null }), { local: marks({ sending: ["qna:4a5b6c7d8e9f"] }) });
    update(m, basicItems());
    expect(m.displayedIds).toEqual(modelOf().orderedIds.filter((id) => id !== "qna:2b3b5c56de32"));
    expect(m.orderedIds).toEqual(modelOf().orderedIds);
    expect([view(m).pill, departed(m).size]).toEqual(["1 new blocking \u2191", 0]);
    m.setHolding(false);
    expect([m.displayedIds, view(m).pill]).toEqual([modelOf().orderedIds, null]);
  });

  // A change to an item shown is no arrival: its row shows the new version at once, in its own place.
  it("whileHoldingAChangedItemShowsItsNewVersionInItsOwnRow", () => {
    const m = modelOf();
    m.setHolding(true);
    const changed = changing("qna:9f3c0d1e2a4b", { rev: 2, ask: "Restart it now?" });
    update(m, [...changed, arrival("qna:2b3b5c56de32", "qna:0c0c0c0c0c0c")]);
    const shown = view(m).sections.questions.flatMap((row) => (row.type === "item" && row.item.id === "qna:9f3c0d1e2a4b" ? [row.item] : []));
    expect(shown.map((one) => [one.rev, one.ask])).toEqual([[2, "Restart it now?"]]);
    expect([m.displayedIds, view(m).pill, departed(m).size]).toEqual([modelOf().orderedIds, "1 new blocking \u2191", 0]);
  });

  // The departures of an update are the rows shown when it came whose items
  // left the stream in it. A row the filter hides, a held arrival and a row
  // the `sending` mark took away were not shown, so their leaving names
  // nothing; each update names only its own.
  it("departedNamesOnlyTheShownRowsWhoseItemsLeftTheStreamInTheLastUpdate", () => {
    const m = modelOf();
    m.setFilter(f({ host: "andoria-08" }));
    // qna:7d0e4b1c9a2f is on hera, so the filter hides its row.
    update(m, without("qna:7d0e4b1c9a2f", "qna:9f3c0d1e2a4b"));
    expect([departed(m), m.displayedIds]).toEqual([new Set(["qna:9f3c0d1e2a4b"]), ["qna:4a5b6c7d8e9f"]]);
    m.setHolding(true);
    const sending = marks({ sending: ["qna:4a5b6c7d8e9f"] });
    const late = arrival("qna:4a5b6c7d8e9f", "qna:0e0e0e0e0e0e");
    update(m, [...without("qna:7d0e4b1c9a2f", "qna:9f3c0d1e2a4b"), late], { local: sending });
    expect([departed(m).size, m.displayedIds, view(m).pill]).toEqual([0, [], "1 new blocking \u2191"]);
    // The answer is applied, and the arrival is closed elsewhere before John saw it.
    update(m, without("qna:7d0e4b1c9a2f", "qna:9f3c0d1e2a4b", "qna:4a5b6c7d8e9f"), { local: sending });
    expect([departed(m).size, view(m).pill]).toEqual([0, null]);
    m.setFilter(null);
    update(m, without("qna:7d0e4b1c9a2f", "qna:9f3c0d1e2a4b", "qna:4a5b6c7d8e9f", "stq:nix-steward:nix-4"));
    expect(departed(m)).toEqual(new Set(["stq:nix-steward:nix-4"]));
    expect(m.displayedIds).not.toContain("stq:nix-steward:nix-4");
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
  // not left it, whether it shows again at once or waits behind the pill as
  // an arrival.
  it("aDepartureThatComesBackBeforeTheScreenReadsIsNone", () => {
    const m = modelOf();
    const read = view(m).generation;
    const elsewhere = changing("qna:9f3c0d1e2a4b", { stream: null });
    update(m, elsewhere);
    update(m, basicItems());
    expect(m.departedSince(read)).toEqual(new Set());
    expect(m.displayedIds).toContain("qna:9f3c0d1e2a4b");
    m.setHolding(true);
    update(m, elsewhere);
    update(m, basicItems());
    expect([m.departedSince(read).size, view(m).pill]).toEqual([0, "1 new blocking \u2191"]);
    expect(m.displayedIds).not.toContain("qna:9f3c0d1e2a4b");
  });

  // The rows' items in the stream's true order, pinned id by id, since
  // orderedIds is the rows' own ids and comparing the two held whatever the
  // order: the questions, the chats, then the notices, each oldest first
  // with its unreachable group's items last; a held arrival in its place
  // though it is not displayed; and the filter's rows alone.
  it("theRowsItemsAreTheStreamsTrueOrder", () => {
    const m = modelOf();
    expect([m.rows.map((one) => one.id), m.orderedIds]).toEqual([ORDER, ORDER]);
    m.setHolding(true);
    update(m, [...basicItems(), arrival("qna:2b3b5c56de32", "qna:0c0c0c0c0c0c", { since: NEWEST })]);
    expect([m.rows.map((one) => one.id), m.displayedIds]).toEqual([[...QUESTIONS, "qna:0c0c0c0c0c0c", ...ORDER.slice(QUESTIONS.length)], ORDER]);
    m.setFilter(f({ host: "andoria-08" }));
    expect(m.rows.map((one) => one.id)).toEqual(["qna:4a5b6c7d8e9f", "qna:9f3c0d1e2a4b"]);
  });

  // The keys' rows: J, K, O and Return pass over the items of an unreachable
  // host's group drawn closed, whose rows do not show, and move through them
  // once John opens it.
  it("theKeysPassOverAClosedUnreachableGroup", () => {
    const m = modelOf();
    const clio = ["qna:c1c2c3c4c5c6", "page:00112233445566778899aabbccddeeff"];
    const open = new Set(["unreachable-questions-clio", "unreachable-notices-clio"]);
    const none = new Set<string>();
    expect(m.displayedIds).toEqual(expect.arrayContaining(clio));
    expect(m.keyedIds(none)).toEqual(m.displayedIds.filter((id) => !clio.includes(id)));
    expect(m.keyedIds(open)).toEqual(m.displayedIds);
    expect(m.keyedIds(new Set(["unreachable-notices-clio"]))).toEqual(m.displayedIds.filter((id) => id !== "qna:c1c2c3c4c5c6"));
    // J from the last question before clio's group: the chats' first row
    // while the group is closed, clio's item once it is open; K back from the
    // chats' first row likewise.
    expect(m.keyTarget("next", "stq:nix-steward:nix-4", none)).toBe("chat:48d63b54-1793914207");
    expect(m.keyTarget("next", "stq:nix-steward:nix-4", open)).toBe("qna:c1c2c3c4c5c6");
    expect(m.keyTarget("previous", "chat:48d63b54-1793914207", none)).toBe("stq:nix-steward:nix-4");
    // With none shown, or one the keys pass over, O opens the first; K before the first and J after the last open nothing.
    expect(m.keyTarget("open", null, none)).toBe("qna:2b3b5c56de32");
    expect(m.keyTarget("open", "qna:c1c2c3c4c5c6", none)).toBe("qna:2b3b5c56de32");
    expect(m.keyTarget("open", "qna:7d0e4b1c9a2f", none)).toBe("qna:7d0e4b1c9a2f");
    expect(m.keyTarget("previous", "qna:2b3b5c56de32", none)).toBeNull();
    expect(m.keyTarget("next", "page:0123456789abcdef0123456789abcdef", none)).toBeNull();
  });

  it("theNewestHeldUpdateIsTheOneShown", () => {
    const m = modelOf();
    m.setHolding(true);
    update(m, [...basicItems(), arrival("qna:2b3b5c56de32", "qna:0c0c0c0c0c0c")]);
    expect(view(m).pill).toBe("1 new blocking \u2191");
    const page = arrival("page:0123456789abcdef0123456789abcdef", NEW_PAGE);
    update(m, [...basicItems(), page]);
    expect(view(m).pill).toBe("1 new \u2191");
    update(m, basicItems());
    expect(view(m).pill).toBeNull();
    update(m, [...basicItems(), page]);
    m.releaseHeld();
    expect(m.displayedIds).toContain(NEW_PAGE);
    expect(m.displayedIds).not.toContain("qna:0c0c0c0c0c0c");
    expect(view(m).pill).toBeNull();
  });

  it("releasingShowsWhatIsHeldAndKeepsHolding", () => {
    const m = modelOf();
    m.setHolding(true);
    update(m, [...basicItems(), arrival("qna:2b3b5c56de32", "qna:0c0c0c0c0c0c")]);
    m.releaseHeld();
    expect(m.displayedIds).toContain("qna:0c0c0c0c0c0c");
    expect(view(m).pill).toBeNull();
    const shown = m.displayedIds;
    update(m, [...basicItems(), arrival("qna:2b3b5c56de32", "qna:0c0c0c0c0c0c"), arrival("qna:9f3c0d1e2a4b", "qna:0d0d0d0d0d0d")]);
    expect([view(m).pill, m.displayedIds]).toEqual(["1 new blocking \u2191", shown]);
    m.releaseHeld();
    m.releaseHeld();
    expect(m.displayedIds).toContain("qna:0d0d0d0d0d0d");
    expect(view(m).pill).toBeNull();
    // Arrivals that left before the next hold are gone: holding again and letting go shows the newest update.
    m.setHolding(false);
    update(m, basicItems());
    m.setHolding(true);
    m.setHolding(false);
    expect([m.displayedIds, view(m).pill]).toEqual([modelOf().orderedIds, null]);
  });

  // A filter set while holding narrows the rows shown and the true order alike; the bar counts the rows shown.
  it("aFilterWhileHoldingNarrowsTheShownRowsAndTheTrueOrder", () => {
    const m = modelOf();
    m.setHolding(true);
    update(m, [...basicItems(), arrival("qna:4a5b6c7d8e9f", "qna:0e0e0e0e0e0e")]);
    m.setFilter(f({ host: "andoria-08" }));
    expect([m.displayedIds, view(m).pill]).toEqual([["qna:4a5b6c7d8e9f", "qna:9f3c0d1e2a4b"], "1 new blocking \u2191"]);
    expect(m.orderedIds).toEqual(["qna:0e0e0e0e0e0e", "qna:4a5b6c7d8e9f", "qna:9f3c0d1e2a4b"]);
    expect(view(m).filterBar).toBe("Filtered: andoria-08 \u00B7 9 hidden (5 blocking) \u00B7 Clear");
    m.setHolding(false);
    expect(m.displayedIds).toEqual(["qna:0e0e0e0e0e0e", "qna:4a5b6c7d8e9f", "qna:9f3c0d1e2a4b"]);
    expect(view(m).filterBar).toBe("Filtered: andoria-08 \u00B7 9 hidden (5 blocking) \u00B7 Clear");
  });

  it("anArrivalOnAnUnreachableHostIsHeldAndJoinsItsGroup", () => {
    const m = modelOf();
    m.setHolding(true);
    const late = arrival("qna:c1c2c3c4c5c6", "qna:0f0f0f0f0f0f", { since: "2026-11-07T21:30:00.000Z" });
    update(m, [...basicItems(), late]);
    expect([view(m).pill, rows(view(m).sections.questions).at(-1)]).toEqual(["1 new blocking \u2191", "clio:qna:c1c2c3c4c5c6"]);
    expect(m.orderedIds).toContain("qna:0f0f0f0f0f0f");
    expect(m.displayedIds).not.toContain("qna:0f0f0f0f0f0f");
    m.setHolding(false);
    expect(rows(view(m).sections.questions).at(-1)).toBe("clio:qna:c1c2c3c4c5c6,qna:0f0f0f0f0f0f");
  });
});

describe("the stream's model: this client's own", () => {
  it("aNewModelShowsNothingAndNoNumber", () => {
    const m = new StreamModel(() => T0);
    expect(view(m)).toEqual({ sections: { questions: [], chats: [], notices: [] }, pill: null, title: "Inbox",
      headers: { questions: "QUESTIONS", chats: "CHATS", notices: "NOTICES" }, filter: null, filterBar: null, generation: 0 });
    expect([m.orderedIds, m.rows, m.displayedIds, m.isHolding, m.awaitingReturn.size, m.departedSince(0).size]).toEqual([[], [], [], false, 0, 0]);
    expect(m.keyTarget("open", null, new Set())).toBeNull();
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
    expect(tellings(() => m.setHolding(true))).toBe(0);
    expect(m.isHolding).toBe(true);
    expect(tellings(() => update(m, [...basicItems(), arrival("qna:2b3b5c56de32", "qna:0c0c0c0c0c0c")]))).toBe(1);
    expect(tellings(() => m.releaseHeld())).toBe(1);
    expect(tellings(() => m.releaseHeld())).toBe(0);
    expect(tellings(() => update(m, [...basicItems(), arrival("qna:2b3b5c56de32", "qna:0d0d0d0d0d0d")]))).toBe(1);
    expect(tellings(() => m.setHolding(false))).toBe(1);
    expect(tellings(() => m.setHolding(false))).toBe(0);
    expect([m.isHolding, view(m).generation]).toEqual([false, 3]);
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
  // blocking notice with the notices; the pill and the filter's bar still
  // count by the run, in whichever section the item shows.
  it("theSectionIsTheKindsAndThePillAndTheBarCountBlockingByTheRun", () => {
    const items = [...changing("chat:48d63b54-1793914207", { stream: "blocking" }).map((one) => (one.id === "qna:9f3c0d1e2a4b" ? { ...one, stream: "rest" } : one))];
    const m = modelOf({ items });
    expect(m.orderedIds).toEqual(ORDER);
    m.setFilter(f({ kinds: ["poll", "yesno", "notice"] }));
    expect(view(m).filterBar).toBe("Filtered: POLL, YES/NO, NOTICE \u00B7 2 hidden (1 blocking) \u00B7 Clear");
    m.setFilter(f({ kinds: ["chat", "notice"] }));
    expect(view(m).filterBar).toBe("Filtered: CHAT, NOTICE \u00B7 7 hidden (6 blocking) \u00B7 Clear");
    m.setFilter(null);
    m.setHolding(true);
    const chat = arrival("chat:48d63b54-1793914207", NEW_CHAT, { stream: "blocking", since: NEWEST });
    update(m, [...items, arrival("qna:2b3b5c56de32", "qna:0c0c0c0c0c0c", { stream: "rest" })]);
    expect(view(m).pill).toBe("1 new \u2191");
    update(m, [...items, arrival("qna:2b3b5c56de32", "qna:0c0c0c0c0c0c", { stream: "rest" }), chat]);
    expect(view(m).pill).toBe("1 new blocking \u2191");
    m.setHolding(false);
    expect(rows(view(m).sections.chats)).toEqual([...CHATS, NEW_CHAT]);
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

  // A row hera took for a write of this device's is awaited only until it
  // comes back into the stream: when it leaves again with no mark of the
  // device's on it and comes back while the list holds, it is an arrival.
  it("aRowThatCameBackIsAwaitedNoLonger", () => {
    const notice = "page:0123456789abcdef0123456789abcdef";
    const m = modelOf();
    m.setHolding(true);
    update(m, changing(notice, { stream: null, state: "held" }), { local: marks({ sending: [notice] }) });
    expect(m.awaitingReturn).toEqual(new Set([notice]));
    update(m, basicItems());                                            // the Undo gave it back
    expect([m.displayedIds, view(m).pill, m.awaitingReturn.size]).toEqual([ORDER, null, 0]);
    update(m, without(notice));
    update(m, basicItems());
    expect([m.displayedIds, view(m).pill]).toEqual([ORDER.filter((id) => id !== notice), "1 new \u2191"]);
  });

  // While the list does not hold, a row hera took is awaited only while the
  // device's mark is on it, since every row shows then: once the mark has
  // lifted, a hold that begins later takes its return for an arrival.
  it("aRowTakenWhileTheListDidNotHoldIsAwaitedOnlyWhileItsMarkIsOn", () => {
    const notice = "page:0123456789abcdef0123456789abcdef";
    const held = (): Item[] => changing(notice, { stream: null, state: "held" });
    const m = modelOf();
    update(m, held(), { local: marks({ sending: [notice] }) });
    expect(m.awaitingReturn).toEqual(new Set([notice]));
    update(m, held());
    expect(m.awaitingReturn).toEqual(new Set());
    m.setHolding(true);
    update(m, basicItems());
    expect([m.displayedIds, view(m).pill]).toEqual([ORDER.filter((id) => id !== notice), "1 new \u2191"]);
  });

  // W7's Task 15 (M11): a snapshot may show an item settled out of the
  // stream while the device's mark is still on it, since the flow lifts its
  // mark only once its own call has ended. Until the mark lifts the write is
  // not known here to have applied, so the item is held as the device's own.
  // Where the mark then lifts on an item still settled, the write applied:
  // the item is awaited no longer, and its later return, while the list
  // holds, is an arrival. Where the mark lifts as the item comes back, as
  // when hera refused the write, it is the device's own mark lifted, and the
  // row is back in its place at once.
  it("aSnapshotSettledWhileTheDevicesMarkIsOnIsHeldUntilTheMarkLifts", () => {
    const notice = "page:0123456789abcdef0123456789abcdef";
    const marked = marks({ sending: [notice] });
    const settled = (): Item[] => changing(notice, { stream: null, state: "marked_read" });
    const m = modelOf();
    m.setHolding(true);
    update(m, basicItems(), { local: marked });
    update(m, settled(), { local: marked });
    expect(m.awaitingReturn, "settled under the mark: held").toEqual(new Set([notice]));
    update(m, settled());
    expect(m.awaitingReturn, "the mark lifted on a settled item: let go").toEqual(new Set());
    update(m, basicItems());
    expect([m.displayedIds, view(m).pill]).toEqual([ORDER.filter((id) => id !== notice), "1 new \u2191"]);
    // The mark lifts as the item comes back.
    const refused = modelOf();
    refused.setHolding(true);
    update(refused, basicItems(), { local: marked });
    update(refused, settled(), { local: marked });
    update(refused, basicItems());
    expect([refused.displayedIds, view(refused).pill, refused.awaitingReturn.size]).toEqual([ORDER, null, 0]);
  });

  // What a filter's sheet offers its choices from (S5.5): the items of the
  // newest update whatever the filter hides, in the stream's true order, the
  // held arrivals among them and the items being sent left out, as the rows are.
  it("theUnfilteredItemsAreTheTrueOrderWhateverTheFilterHides", () => {
    const m = modelOf();
    expect(m.unfiltered.map((one) => one.id)).toEqual(ORDER);
    expect(m.unfiltered).toEqual(m.rows);
    m.setFilter(f({ host: "andoria-08" }));
    expect(m.rows.length).toBeLessThan(ORDER.length);
    expect(m.unfiltered.map((one) => one.id)).toEqual(ORDER);
    m.setFilter(f({ kinds: ["no-such-kind"] }));
    expect([m.rows, m.unfiltered.map((one) => one.id)]).toEqual([[], ORDER]);
    // An arrival held behind the pill is among them, as it is in the true order; an item being sent is not.
    m.setHolding(true);
    update(m, [...basicItems(), arrival("page:0123456789abcdef0123456789abcdef", NEW_PAGE)], { local: marks({ sending: ["qna:2b3b5c56de32"] }) });
    expect(m.unfiltered.map((one) => one.id).sort()).toEqual([...ORDER.filter((id) => id !== "qna:2b3b5c56de32"), NEW_PAGE].sort());
    expect(new StreamModel(() => T0).unfiltered).toEqual([]);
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
    const steward = item("stq:nix-steward:nix-4");
    expect(filterMatches(f(), steward)).toBe(true);
    expect(filterMatches(f({ kinds: ["poll"], host: "hera", group: "conductor", steward: "nix-steward", topic: "nix-config" }), steward)).toBe(true);
    for (const part of [{ kinds: ["chat"] }, { host: "clio" }, { group: "my-sessions" }, { steward: "ingest-steward" }, { topic: "ingest" }, { riskyOnly: true }])
      expect(filterMatches(f({ kinds: ["poll"], host: "hera", group: "conductor", steward: "nix-steward", topic: "nix-config", ...part }), steward),
        JSON.stringify(part)).toBe(false);
    // An item with no group, steward or topic matches no filter on one.
    const gateway: Item = { ...steward, asker: { ...steward.asker, group: null, steward: null, topic: null } };
    expect([f({ group: "conductor" }), f({ steward: "nix-steward" }), f({ topic: "nix-config" })].map((one) => filterMatches(one, gateway)))
      .toEqual([false, false, false]);
  });
});
