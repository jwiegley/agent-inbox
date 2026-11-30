// What the stream's screen draws of the model's rows (S5.7):
// DrawnStreamContractTests.swift translated, each test under its Swift name
// and over a real StreamModel. A row is kept where it was while a finger is
// down, reading its stored item's reason, and none is while no finger is
// down, at a filter's change or inside an unreachable host's group; two
// updates before one read; the kept rows' tickets; the identity of an item's
// row, which a change of its served digest moves on, and a move of its place
// while a finger is down; and the places, counted down both runs.
//
// The Swift's fixture stream is the sample stream-basic, each of its events
// read by decodeEvent as a sync serves it. The Swift's DrawnStream is a value
// and here it is an object, so that `drawn(m)` makes a new one at each call
// as the Swift's does; what the Swift reads off its model (`blocking`,
// `rest`) is read off the model's one view, whose rows stand since J82 in
// three sections, the questions, the chats and the notices, each newest
// first; the Swift's `departed` is
// `departedSince` of the generation before the last; `m.filter = ...` is
// `setFilter`; and the store the Swift's `resolved` stands for is a Map the
// tests fill.
import { describe, expect, it } from "vitest";
import { DrawnStream, KEPT_FOR_MS } from "../../../src/core/stream/drawn";
import type { DrawnRow } from "../../../src/core/stream/drawn";
import { NO_MARKS } from "../../../src/core/stream/local";
import type { LocalState, Run, Section } from "../../../src/core/stream/local";
import { StreamModel } from "../../../src/core/stream/model";
import { decodeEvent } from "../../../src/core/wire/events";
import { decodeHealth } from "../../../src/core/wire/health";
import type { Health } from "../../../src/core/wire/health";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import type { JsonValue } from "../../../src/core/wire/json";
import { decodeCounts } from "../../../src/core/wire/sync";
import type { Counts } from "../../../src/core/wire/sync";
import { formatWireTime } from "../../../src/core/wire/time";
import { T0 } from "../../support/keys";
import { fixture } from "../../support/node";
import { itemEvent } from "../../support/pages";

// The sample stream-basic: the log's events, each naming the sample of its
// item, and the counts and the health every sync serves beside them.
const BASIC = parseJson(fixture("stream-basic")) as { events: { seq: number; item: string }[]; counts: JsonValue; health: JsonValue };

// The sample's items as a sync serves them, in the order of its events (Fixtures.streamBasicItems).
function basicItems(): Item[] {
  return BASIC.events.map((entry) => {
    const event = decodeEvent(parseJson(JSON.stringify(itemEvent(entry.seq, entry.item, { context: null }))));
    if (event.payload.type !== "item") throw new Error("the sample " + entry.item + " did not read as an item");
    return event.payload.item;
  });
}

function basicCounts(): Counts {
  return decodeCounts(BASIC.counts);
}

function basicHealth(): Health {
  return decodeHealth(BASIC.health);
}

// Rows of the sample: the questions stand first, newest first, then the chats, then the notices, each section's unreachable group last (J82).
const poll = "qna:2b3b5c56de32", positron = "qna:7d0e4b1c9a2f", yesno = "qna:4a5b6c7d8e9f", second = "qna:9f3c0d1e2a4b";
const nix = "stq:nix-steward:nix-4", grouped = "qna:c1c2c3c4c5c6";
const notice = "page:0123456789abcdef0123456789abcdef", groupedNotice = "page:00112233445566778899aabbccddeeff";

// A device's marks: NO_MARKS with these in place of its own.
function marks(of: { sending?: string[]; queued?: string[]; opened?: string[]; notSent?: Partial<Record<Run, number>> }): LocalState {
  return {
    ...NO_MARKS,
    sending: new Set(of.sending ?? []),
    queued: new Set(of.queued ?? []),
    opened: new Set(of.opened ?? []),
    notSent: { blocking: of.notSent?.blocking ?? 0, rest: of.notSent?.rest ?? 0 },
  };
}

function update(m: StreamModel, items: Item[], local: LocalState = NO_MARKS): void {
  m.update(items, basicCounts(), basicHealth(), local);
}

function model(local: LocalState = NO_MARKS): StreamModel {
  const m = new StreamModel(() => T0);
  update(m, basicItems(), local);
  return m;
}

// The sample's items with `change` made to each item whose id is among `ids`.
function changing(ids: string[], change: Partial<Item>): Item[] {
  return basicItems().map((one) => (ids.includes(one.id) ? { ...one, ...change } : one));
}

// The sample's items with those of `ids` out of the stream, as when they are resolved elsewhere.
function leaving(ids: string[]): Item[] {
  return changing(ids, { stream: null });
}

// The store, filled with the snapshot of each of the sample's items once it
// has left the stream: no run, and the reason the gateway gives (C11).
const STORE = new Map<string, Item>(basicItems().map((one) => [
  one.id, { ...one, stream: null, reason: { code: "answered_in_pane", text: "Answered in the pane: B", at: formatWireTime(T0) } },
]));

function resolved(id: string): Item | null {
  return STORE.get(id) ?? null;
}

// The sample's item of that id.
function sample(id: string): Item {
  const found = basicItems().find((one) => one.id === id);
  if (found === undefined) throw new Error("the sample stream-basic has no item " + id);
  return found;
}

// Notes the model's rows as the screen does after each change of them: the tickets of the rows it began keeping.
function note(d: DrawnStream, m: StreamModel, fingerDown: boolean, stored: (id: string) => Item | null = () => null): number[] {
  return d.update(m, fingerDown, stored);
}

// The rows drawn of a section.
function rowsOf(d: DrawnStream, m: StreamModel, section: Section): DrawnRow[] {
  return d.rows(section, m.view.get().sections[section]);
}

// The identity of each row drawn, down the three sections.
function ids(d: DrawnStream, m: StreamModel): string[] {
  return [...rowsOf(d, m, "questions"), ...rowsOf(d, m, "chats"), ...rowsOf(d, m, "notices")].map((row) => row.id);
}

// The screen as it first draws the sample.
function drawn(m: StreamModel): DrawnStream {
  const d = new DrawnStream();
  note(d, m, false);
  return d;
}

// The item of the row kept under that id among the questions.
function keptItem(d: DrawnStream, m: StreamModel, id: string): Item {
  const kept = rowsOf(d, m, "questions").find((row) => row.id === id);
  if (kept === undefined || kept.content.type !== "departing") throw new Error("no row is kept as " + id);
  return kept.content.item;
}

describe("DrawnStreamContractTests.swift", () => {
  // Rows kept where they were (S5.7)

  it("theFirstDrawingIsTheModelsRowsEachItemsAtItsFirstGeneration", () => {
    const m = model();
    expect(ids(drawn(m), m)).toEqual([
      nix + "#0", "stq:ingest-steward:ingest-2#0", second + "#0", yesno + "#0", positron + "#0", poll + "#0",
      "unreachable-questions-clio", "page:fedcba9876543210fedcba9876543210#0", "chat:48d63b54-1793914207#0", notice + "#0",
      "unreachable-notices-clio",
    ]);
    expect([drawn(m).isKeeping, drawn(m).keyOf(grouped)]).toEqual([false, grouped + "#0"]);
  });

  // The row takes its place again as a row kept, reading the stored item's
  // reason, and nothing else moves, so no other row is drawn anew.
  it("aRowWhoseItemLeavesWhileAFingerIsDownStaysWhereItWasReadingItsReason", () => {
    const m = model();
    const d = drawn(m);
    const before = ids(d, m);
    update(m, leaving([yesno]));
    const tickets = note(d, m, true, resolved);
    expect([tickets.length, d.isKeeping]).toEqual([1, true]);
    expect(ids(d, m)).toEqual(before.map((id) => (id === yesno + "#0" ? "departing-" + yesno : id)));
    // The row kept reads the stored item, which is in no run, and keeps the mark of the run its item was drawn in.
    const kept = rowsOf(d, m, "questions").find((row) => row.id === "departing-" + yesno);
    expect(kept?.content).toEqual({ type: "departing", item: resolved(yesno), run: "blocking" });
    expect(keptItem(d, m, "departing-" + yesno).reason?.text).toBe("Answered in the pane: B");
  });

  // A kept row with no stored item reads the item as it was last drawn.
  it("aRowKeptWithNoStoredItemReadsTheItemAsLastDrawn", () => {
    const m = model();
    const d = drawn(m);
    const chat = "chat:48d63b54-1793914207";
    update(m, leaving([yesno, chat]));
    note(d, m, true);
    const kept = rowsOf(d, m, "questions").find((row) => row.id === "departing-" + yesno);
    expect(kept?.content).toEqual({ type: "departing", item: sample(yesno), run: "blocking" });
    // A row is kept in its own section, at its place, with its own run's mark.
    expect(rowsOf(d, m, "chats").map((row) => row.content)).toEqual([{ type: "item", item: sample("page:fedcba9876543210fedcba9876543210") },
      { type: "departing", item: sample(chat), run: "rest" }]);
  });

  it("aRowWhoseItemLeavesWithNoFingerDownGoesAtOnceAndTheRowsBelowMoveUpUnchanged", () => {
    const m = model();
    const d = drawn(m);
    const before = ids(d, m);
    update(m, leaving([yesno]));
    expect([note(d, m, false, resolved), d.isKeeping]).toEqual([[], false]);
    expect(ids(d, m)).toEqual(before.filter((id) => id !== yesno + "#0"));
  });

  // No one can answer an item on an unreachable host, so its row, inside the host's group, leaves at once.
  it("aRowInsideAnUnreachableHostsGroupLeavesAtOnce", () => {
    const m = model();
    const d = drawn(m);
    update(m, leaving([grouped]));
    expect([note(d, m, true, resolved), d.isKeeping]).toEqual([[], false]);
    expect(ids(d, m)).not.toContain("unreachable-questions-clio");
  });

  // A departure is the screen's once: a filter's change of the rows, which is
  // no update, keeps nothing, finger down or not.
  it("aFilterChangeKeepsNoRow", () => {
    const m = model();
    const d = drawn(m);
    update(m, leaving([yesno]));
    note(d, m, false, resolved);
    m.setFilter({ kinds: [], host: "andoria-08", group: null, steward: null, topic: null, riskyOnly: false });
    expect([note(d, m, true, resolved), d.isKeeping]).toEqual([[], false]);
    m.setFilter(null);
    expect([note(d, m, true, resolved), d.isKeeping]).toEqual([[], false]);
  });

  // Two updates before the screen reads: the second, the device's own
  // `sending` mark, as the outbox's flush makes it, names no departure of its
  // own, and the first update's row is kept all the same.
  it("twoUpdatesBeforeOneReadKeepTheFirstUpdatesRow", () => {
    const m = model();
    const d = drawn(m);
    update(m, leaving([yesno]));
    update(m, leaving([yesno]), marks({ sending: [poll] }));
    expect(m.departedSince(m.view.get().generation - 1).size).toBe(0);
    expect(note(d, m, true, resolved)).toHaveLength(1);
    expect(rowsOf(d, m, "questions").map((row) => row.id)).toContain("departing-" + yesno);
  });

  // A kept row goes at its ticket's expiry, or at once when its item is shown
  // again; an earlier ticket of the same item takes no later row with it.
  it("aKeptRowGoesAtItsTicketsExpiryOrWhenItsItemComesBack", () => {
    expect(KEPT_FOR_MS).toBe(2_000);
    const m = model();
    const d = drawn(m);
    update(m, leaving([yesno]));
    const first = note(d, m, true, resolved);
    update(m, basicItems());
    note(d, m, true, resolved);
    expect(d.isKeeping).toBe(false);
    expect(ids(d, m)).toContain(yesno + "#0");
    update(m, leaving([yesno]));
    const later = note(d, m, true, resolved);
    expect([first.length, later.length]).toEqual([1, 1]);
    expect(first).not.toEqual(later);
    for (const ticket of first) d.expire(ticket, true);
    expect(d.isKeeping).toBe(true);
    expect(ids(d, m)).toContain("departing-" + yesno);
    const before = ids(d, m);
    for (const ticket of later) d.expire(ticket, false);
    expect(d.isKeeping).toBe(false);
    expect(ids(d, m)).toEqual(before.filter((id) => id !== "departing-" + yesno));
    for (const ticket of later) d.expire(ticket, false);
    expect(ids(d, m)).toEqual(before.filter((id) => id !== "departing-" + yesno));
  });

  // A kept row's expiry that comes after an update and before the screen
  // takes it notes the rows as last drawn, never as the model now holds them:
  // the row that update took away keeps its place, and is kept reading its
  // reason.
  it("anExpiryBeforeTheScreenTakesAnUpdateLeavesThatUpdatesRowItsPlaceAndReason", () => {
    const m = model();
    const d = drawn(m);
    update(m, leaving([yesno]));
    const first = note(d, m, true, resolved);
    update(m, leaving([yesno, second]));
    for (const ticket of first) d.expire(ticket, true);
    expect(note(d, m, true, resolved)).toHaveLength(1);
    expect(keptItem(d, m, "departing-" + second).reason?.text).toBe("Answered in the pane: B");
    expect(ids(d, m)).not.toContain("departing-" + yesno);
  });

  // Each screen reads the model's departures by itself: both keep the row.
  it("twoScreensEachKeepTheRowOfOneDeparture", () => {
    const m = model();
    const one = drawn(m), other = drawn(m);
    update(m, leaving([yesno]));
    expect(note(one, m, true, resolved)).toHaveLength(1);
    expect(note(other, m, true, resolved)).toHaveLength(1);
    expect(ids(one, m)).toContain("departing-" + yesno);
    expect(ids(other, m)).toContain("departing-" + yesno);
  });

  // Rows drawn anew

  // A change of an item's served digest draws its row anew, finger down or
  // not, inside a group too; a change that leaves the digest as it is, a mark
  // of the device's own among them, does not.
  it("aChangedItemIsDrawnAnewFingerDownOrNot", () => {
    const m = model();
    const d = drawn(m);
    update(m, changing([yesno, grouped], { rev: 2, display_digest: "a".repeat(64) }));
    note(d, m, false);
    expect([d.keyOf(yesno), d.keyOf(grouped), d.keyOf(second)]).toEqual([yesno + "#1", grouped + "#1", second + "#0"]);
    update(m, changing([yesno], { rev: 3, display_digest: "b".repeat(64) }));
    note(d, m, true);
    expect(d.keyOf(yesno)).toBe(yesno + "#2");
    update(m, changing([yesno], { rev: 4, display_digest: "b".repeat(64) }), marks({ queued: [yesno], opened: [yesno] }));
    note(d, m, true);
    expect([d.keyOf(yesno), d.keyOf(second)]).toEqual([yesno + "#2", second + "#0"]);
  });

  // A row that moves to another place is drawn anew while a finger is down,
  // and only then: John's own answer takes the top row away with no finger
  // down, and when it comes back under a finger, every row below it has moved
  // a place, in every section and inside the groups.
  it("aRowThatMovesIsDrawnAnewOnlyWhileAFingerIsDown", () => {
    const m = model();
    const d = drawn(m);
    const before = ids(d, m);
    update(m, basicItems(), marks({ sending: [nix] }));
    note(d, m, false);
    expect(ids(d, m)).toEqual(before.filter((id) => id !== nix + "#0"));
    update(m, basicItems());
    note(d, m, true);
    expect([d.keyOf(nix), d.keyOf(positron), d.keyOf(grouped)]).toEqual([nix + "#0", positron + "#1", grouped + "#1"]);
    expect([d.keyOf("chat:48d63b54-1793914207"), d.keyOf(notice), d.keyOf(groupedNotice)]).toEqual(["chat:48d63b54-1793914207#1", notice + "#1", groupedNotice + "#1"]);
  });

  // Places

  // The Swift's placesCountDownBothRunsWithGroupsTheOutboxAndKeptRows, under
  // J82's rule. Places run down the sections: each item's row, each item of
  // a group in turn, and the outbox's row, which heads the questions, and
  // each kept row as one. The rows on screen are given top first, a kept
  // row's item among them no more.
  it("placesCountDownTheSectionsWithGroupsTheOutboxAndKeptRows", () => {
    const outbox = marks({ notSent: { rest: 1 } });
    const m = model(outbox);
    const d = drawn(m);
    expect([d.placeOf(nix), d.placeOf(poll), d.placeOf(grouped)]).toEqual([1, 6, 7]);
    expect([d.placeOf("chat:48d63b54-1793914207"), d.placeOf(notice), d.placeOf(groupedNotice)]).toEqual([9, 10, 11]);
    update(m, leaving([yesno]), outbox);
    note(d, m, true, resolved);
    expect([d.placeOf(yesno), d.placeOf(second), d.placeOf(groupedNotice)]).toEqual([null, 3, 11]);
    expect(d.keyOf(second)).toBe(second + "#0");
    expect(d.onScreen(new Set([groupedNotice, grouped, poll, yesno, "qna:000000000000"])).map((one) => one.id)).toEqual([poll, grouped, groupedNotice]);
  });
});
