// The tools over the Inbox's list and the parts of the filter's form
// (src/core/stream/tools.ts; J141 as the lead applied it on 2026-12-04):
// which are wanted, which parts the form holds, and what is drawn of the
// tools where a pointer rests by them.
import { describe, expect, it } from "vitest";
import { filterChoices } from "../../../src/core/stream/choices";
import type { StreamFilter } from "../../../src/core/stream/filter";
import type { ScreenRow } from "../../../src/core/stream/screen";
import { drawsANotice, drawsARow, filterParts, formHasPart, ToolsShown, toolsWanted } from "../../../src/core/stream/tools";
import type { StreamTools } from "../../../src/core/stream/tools";
import { decodeItem } from "../../../src/core/wire/item";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { fixture } from "../../support/node";

const NONE: StreamFilter = { kinds: [], host: null, group: null, riskyOnly: false };
const item = (name: string, over: Partial<Item> = {}): Item => ({ ...decodeItem(parseJson(fixture(name))), ...over });
const POLL = item("c17-poll");
// The same poll as a notice.
const NOTICE = item("c17-poll", { id: "page:0123456789abcdef0123456789abcdef", kind: "notice" });

// A row of the list's as the screen draws it, of which the tools read its type, its item's kind and a group's rows.
const row = (of: Item): ScreenRow => ({ type: "item", key: of.id, itemId: of.id, item: of }) as unknown as ScreenRow;
const was = (of: Item): ScreenRow => ({ type: "was", key: of.id, itemId: of.id, item: of }) as unknown as ScreenRow;
const group = (...rows: ScreenRow[]): ScreenRow => ({ type: "group", key: "host:clio", rows }) as unknown as ScreenRow;
const REVIEW: ScreenRow = { type: "review", key: "review", line: "2 answers not sent" };
const sections = (...rows: ScreenRow[]): { rows: ScreenRow[] }[] => [{ rows: [] }, { rows }];

describe("the parts of the filter's form", () => {
  it("holdsWhatTheStreamsItemsOfferAndLeavesOutAPartWithNothingToChoose", () => {
    const parts = filterParts(filterChoices([POLL]), null);
    expect(parts).toEqual({ kinds: ["poll"], host: [POLL.asker.host], group: POLL.asker.group === null ? [] : [POLL.asker.group] });
    expect(formHasPart(parts)).toBe(true);
  });

  it("keepsWhatTheFilterIsSetToSoThatItCanBeLetGo", () => {
    const set: StreamFilter = { ...NONE, kinds: ["chat"], host: "vulcan" };
    const parts = filterParts(filterChoices([POLL]), set);
    expect([parts.kinds, parts.host]).toEqual([["poll", "chat"], [POLL.asker.host, "vulcan"]]);
    // What the filter is set to and the stream holds is offered once.
    expect(filterParts(filterChoices([POLL]), { ...NONE, kinds: ["poll"], host: POLL.asker.host }).host).toEqual([POLL.asker.host]);
    // With no item at all only what is set is a part.
    const none = filterParts(filterChoices([]), { ...NONE, group: "alpha" });
    expect([none, formHasPart(none)]).toEqual([{ kinds: [], host: [], group: ["alpha"] }, true]);
  });

  // CC-210. A filter set to `poll` over a stream whose one question lists no option: the form offers the ask, which
  // the stream holds, and keeps the poll, which it does not, so that it can be let go.
  it("offersTheAskTheStreamHoldsAndKeepsAPollThatIsSet", () => {
    const asks = item("c17-poll", { id: "page:" + "5".repeat(32), options: [] });
    expect(filterParts(filterChoices([asks]), null).kinds).toEqual(["ask"]);
    expect(filterParts(filterChoices([asks]), { ...NONE, kinds: ["poll"] }).kinds).toEqual(["ask", "poll"]);
    expect(filterParts(filterChoices([asks, POLL]), { ...NONE, kinds: ["poll"] }).kinds).toEqual(["poll", "ask"]);
    // And a filter set to `ask` over a stream that holds none keeps it.
    expect(filterParts(filterChoices([POLL]), { ...NONE, kinds: ["ask"] }).kinds).toEqual(["poll", "ask"]);
  });

  it("holdsNoPartForAnEmptyStreamWithNoFilter", () => {
    const parts = filterParts(filterChoices([]), null);
    expect([parts, formHasPart(parts)]).toEqual([{ kinds: [], host: [], group: [] }, false]);
    // `Risky only` is no part: it narrows a list, and an empty one has nothing to narrow.
    expect(formHasPart(filterParts(filterChoices([]), { ...NONE, riskyOnly: true }))).toBe(false);
  });
});

describe("what the list draws, as the tools read it", () => {
  it("drawsARowOfAnyKindAndANoticeOnlyWhereOneCanBePicked", () => {
    expect([drawsARow([]), drawsARow(sections()), drawsANotice(sections())]).toEqual([false, false, false]);
    expect([drawsARow(sections(row(POLL))), drawsANotice(sections(row(POLL)))]).toEqual([true, false]);
    expect([drawsARow(sections(row(POLL), row(NOTICE))), drawsANotice(sections(row(POLL), row(NOTICE)))]).toEqual([true, true]);
    // A notice in an unreachable host's group that is open is drawn; in one that is shut its row is not.
    expect([drawsANotice(sections(group(row(POLL), row(NOTICE)))), drawsANotice(sections(group())), drawsARow(sections(group()))]).toEqual([true, false, true]);
    // A row of what was is picked by nothing, and the row of the answers not sent is no notice; each is a row.
    expect([drawsANotice(sections(was(NOTICE))), drawsANotice(sections(group(was(NOTICE)))), drawsANotice(sections(REVIEW))]).toEqual([false, false, false]);
    expect([drawsARow(sections(was(NOTICE))), drawsARow(sections(REVIEW))]).toEqual([true, true]);
  });
});

describe("the tools the list wants", () => {
  const OFF = { rows: false, notice: false, filterSet: false, formOpen: false, formHasPart: false, picking: false };

  it("wantsNoToolOverAnEmptyListWithNoFilterSet", () => {
    expect(toolsWanted(OFF)).toEqual({ filter: false, select: false });
    // Nor Filter where rows are drawn and the form would hold no part: the row of the answers not sent alone, or rows of what was.
    expect(toolsWanted({ ...OFF, rows: true })).toEqual({ filter: false, select: false });
    // Nor where the form would hold a part and the list draws no row, as while it gathers.
    expect(toolsWanted({ ...OFF, formHasPart: true })).toEqual({ filter: false, select: false });
  });

  it("wantsFilterWhileTheListDrawsARowItsFormHasAPartFor", () => {
    expect(toolsWanted({ ...OFF, rows: true, formHasPart: true })).toEqual({ filter: true, select: false });
  });

  it("keepsFilterWhileAFilterIsSetAndWhileItsFormIsOpenWhateverTheListHolds", () => {
    // A filter that hides every row: Filter is how he lets it go.
    expect(toolsWanted({ ...OFF, filterSet: true })).toEqual({ filter: true, select: false });
    // The form open over a list that another hand emptied: the control he is using does not leave.
    expect(toolsWanted({ ...OFF, formOpen: true })).toEqual({ filter: true, select: false });
  });

  it("wantsSelectOnlyWhileTheListDrawsANoticeAndForAsLongAsHeIsInItsMode", () => {
    expect(toolsWanted({ ...OFF, rows: true, formHasPart: true, notice: true })).toEqual({ filter: true, select: true });
    expect(toolsWanted({ ...OFF, rows: true, formHasPart: true, notice: false })).toEqual({ filter: true, select: false });
    // In its mode it stays, over a list with no notice left and over an empty one.
    expect(toolsWanted({ ...OFF, rows: true, formHasPart: true, picking: true })).toEqual({ filter: true, select: true });
    expect(toolsWanted({ ...OFF, picking: true })).toEqual({ filter: false, select: true });
  });
});

// What is drawn follows what is wanted only where no pointer rests on what would change (J117).
describe("the tools as they are drawn under a pointer that rests", () => {
  const NO: StreamTools = { filter: false, select: false }, FILTER: StreamTools = { filter: true, select: false }, BOTH: StreamTools = { filter: true, select: true };

  it("followsAtOnceWithNoPointerInTheirRoom", () => {
    const shown = new ToolsShown();
    expect(shown.take(NO, "away")).toEqual({ filter: false, select: false, room: false });
    expect(shown.take(FILTER, "away")).toEqual({ filter: true, select: false, room: false });
    expect(shown.take(BOTH, "away")).toEqual({ filter: true, select: true, room: false });
    expect(shown.take(NO, "away")).toEqual({ filter: false, select: false, room: false });
  });

  it("drawsItsFirstDrawingAsWantedWhereverThePointerIs", () => {
    expect(new ToolsShown().take(BOTH, "room")).toEqual({ filter: true, select: true, room: false });
    expect(new ToolsShown().take(FILTER, "filter")).toEqual({ filter: true, select: false, room: false });
  });

  it("letsSelectComeAndGoBesideAFilterThePointerRestsOnAndKeepsFilter", () => {
    const shown = new ToolsShown();
    shown.take(FILTER, "away");
    // A notice arrives, and leaves: Select comes after Filter and goes, and Filter stands.
    expect(shown.take(BOTH, "filter")).toEqual({ filter: true, select: true, room: false });
    expect(shown.take(FILTER, "filter")).toEqual({ filter: true, select: false, room: false });
    // The list empties by another hand: Filter stays under the pointer until it has left.
    expect(shown.take(NO, "filter")).toEqual({ filter: true, select: false, room: false });
    expect(shown.take(NO, "away")).toEqual({ filter: false, select: false, room: false });
  });

  it("bringsAndTakesNothingWhileThePointerRestsElsewhereInTheRoom", () => {
    // A first row arrives on an empty list with the pointer where Filter would stand: no tool comes until it has left.
    const empty = new ToolsShown();
    empty.take(NO, "away");
    expect(empty.take(BOTH, "room")).toEqual({ filter: false, select: false, room: false });
    expect(empty.take(BOTH, "room")).toEqual({ filter: false, select: false, room: false });
    expect(empty.take(BOTH, "away")).toEqual({ filter: true, select: true, room: false });
    // The pointer on Select as the last notice leaves by another hand: Select stays until it has left.
    expect(empty.take(FILTER, "room")).toEqual({ filter: true, select: true, room: false });
    expect(empty.take(NO, "room")).toEqual({ filter: true, select: true, room: false });
    expect(empty.take(FILTER, "away")).toEqual({ filter: true, select: false, room: false });
  });

  it("keepsFiltersPlaceUnseenBeforeASelectThatStandsWithoutIt", () => {
    // In Select's mode over a list that another hand emptied, with no filter set: Filter is not drawn, and Select stands where it stood.
    const shown = new ToolsShown();
    shown.take(BOTH, "away");
    expect(shown.take({ filter: false, select: true }, "away")).toEqual({ filter: false, select: true, room: true });
    // Left, with nothing to pick: neither stands, and no room is kept before nothing.
    expect(shown.take(NO, "away")).toEqual({ filter: false, select: false, room: false });
  });
});
